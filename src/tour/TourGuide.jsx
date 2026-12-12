import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import "./tour.css";
import { buildSteps, getEnv, resolveStep } from "./tourSteps.js";

const PAD = 8; // breathing room around the spotlighted element
const GAP = 14; // distance between the element and the card
const EDGE = 12; // minimum distance from the screen edge
const CARD_W = 340;
const ADVANCE_DELAY = 900; // ms to show "Nice!" before moving on
// How long to wait for a target that is not on screen. After a mode switch the other
// mode has to mount first, so allow a while; otherwise a missing target will not appear
// by itself, and several in a row must not leave the person staring at a dimmed screen.
const WAIT_AFTER_MODE_SWITCH = 1800;
const WAIT_OTHERWISE = 200;

// --- geometry ------------------------------------------------------------------

function measure(el) {
	if (!el) return null;
	const r = el.getBoundingClientRect();
	return { top: r.top, left: r.left, width: r.width, height: r.height };
}

const sameBox = (a, b) =>
	a === b ||
	(a &&
		b &&
		Math.abs(a.top - b.top) < 0.5 &&
		Math.abs(a.left - b.left) < 0.5 &&
		Math.abs(a.width - b.width) < 0.5 &&
		Math.abs(a.height - b.height) < 0.5);

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

// The part of the box that is actually on screen, grown by PAD.
function toHole(box, vw, vh) {
	const top = clamp(box.top - PAD, 0, vh);
	const left = clamp(box.left - PAD, 0, vw);
	const bottom = clamp(box.top + box.height + PAD, 0, vh);
	const right = clamp(box.left + box.width + PAD, 0, vw);
	return { top, left, width: right - left, height: bottom - top };
}

function placeCard({ box, placement, w, h, vw, vh }) {
	if (!box) return { left: (vw - w) / 2, top: (vh - h) / 2 };

	// Narrow screens: a sheet at the top or bottom, whichever side the target is not on.
	if (vw <= 700) {
		const mid = box.top + box.height / 2;
		return { left: (vw - w) / 2, top: mid > vh / 2 ? EDGE : vh - h - EDGE };
	}

	const midX = box.left + box.width / 2;
	const midY = box.top + box.height / 2;
	const right = box.left + box.width;
	const bottom = box.top + box.height;

	// Work on the map itself happens around its middle, so tuck the card into a corner.
	if (placement === "corner") {
		return { left: clamp(box.left + 16, EDGE, vw - w - EDGE), top: clamp(bottom - h - 28, EDGE, vh - h - EDGE) };
	}

	const at = {
		right: { left: right + GAP, top: midY - h / 2 },
		left: { left: box.left - GAP - w, top: midY - h / 2 },
		bottom: { left: midX - w / 2, top: bottom + GAP },
		top: { left: midX - w / 2, top: box.top - GAP - h },
	};
	const fits = {
		right: vw - right - GAP - EDGE >= w,
		left: box.left - GAP - EDGE >= w,
		bottom: vh - bottom - GAP - EDGE >= h,
		top: box.top - GAP - EDGE >= h,
	};
	const side = [placement, "right", "left", "bottom", "top"].find((s) => at[s] && fits[s]);
	const pos = side ? at[side] : { left: midX - w / 2, top: vh - h - 24 };
	return { left: clamp(pos.left, EDGE, vw - w - EDGE), top: clamp(pos.top, EDGE, vh - h - EDGE) };
}

// Bring a target into view if it is off screen (the sidebar scrolls).
function reveal(el) {
	const r = el.getBoundingClientRect();
	const vh = window.innerHeight;
	if (r.top >= EDGE && r.bottom <= vh - EDGE) return;
	el.scrollIntoView({ block: r.height > vh * 0.6 ? "start" : "center", behavior: "smooth" });
}

function useViewport() {
	const read = () => ({ vw: window.innerWidth, vh: window.innerHeight });
	const [vp, setVp] = useState(read);
	useEffect(() => {
		const onResize = () => setVp(read());
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, []);
	return vp;
}

// --- the question asked on every page load ------------------------------------------

function TourPrompt({ onYes, onNo }) {
	const yesRef = useRef(null);
	useEffect(() => {
		yesRef.current?.focus();
		const onKey = (e) => e.key === "Escape" && onNo();
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onNo]);

	return (
		<div className="tour-layer">
			<div className="tour-scrim" />
			<div
				className="tour-card tour-card--prompt"
				role="dialog"
				aria-modal="true"
				aria-labelledby="tour-ask-title">
				<h2 id="tour-ask-title">Want a quick tour?</h2>
				<p>
					A two-minute walkthrough of the whole workflow. It’s interactive: you’ll try the real controls as
					you go.
				</p>
				<div className="tour-actions">
					<button
						type="button"
						className="tour-btn"
						onClick={onNo}>
						No thanks
					</button>
					<button
						type="button"
						className="tour-btn tour-btn--primary"
						ref={yesRef}
						onClick={onYes}>
						Yes, show me around
					</button>
				</div>
			</div>
		</div>
	);
}

// --- the tour itself ------------------------------------------------------------------

function TourRunner({ steps, mode, requestMode, onEnd }) {
	const { vw, vh } = useViewport();
	const [index, setIndex] = useState(0);
	const [cur, setCur] = useState(null); // the current step, resolved against what is on screen
	const [box, setBox] = useState(null); // where its target is, in viewport pixels
	const [done, setDone] = useState(false); // the person did what the step asked

	const modeRef = useRef(mode);
	modeRef.current = mode;
	const indexRef = useRef(0);
	indexRef.current = index;
	const dirRef = useRef(1); // which way we are travelling, so skipped steps keep going that way
	const cardRef = useRef(null);
	const primaryRef = useRef(null);
	const [cardH, setCardH] = useState(220);

	const go = useCallback(
		(dir) => {
			dirRef.current = dir;
			const next = indexRef.current + dir;
			if (next >= steps.length) onEnd();
			else setIndex(Math.max(0, next));
		},
		[steps, onEnd],
	);

	// Entering a step: switch mode if the step lives in the other one, wait for its
	// target to exist, then show it. Only `index` restarts this, so if the person
	// flips the mode switch mid-step the tour does not fight them.
	useEffect(() => {
		const raw = steps[index];
		let cancelled = false;
		let timer;
		const startedAt = performance.now();
		setCur(null);
		setDone(false);

		const switching = Boolean(raw.mode && raw.mode !== modeRef.current);
		if (switching) requestMode(raw.mode);
		const patience = switching ? WAIT_AFTER_MODE_SWITCH : WAIT_OTHERWISE;

		const show = (step, el) => {
			if (el && step.scroll !== false) reveal(el);
			setBox(measure(el));
			setCur(step);
		};

		const tick = () => {
			if (cancelled) return;
			const step = resolveStep(raw, getEnv());
			if (step.skip) return go(dirRef.current);
			const el = step.target ? document.querySelector(step.target) : null;
			if (!step.target || el) return show(step, el);
			if (performance.now() - startedAt > patience) {
				if (step.optional) return go(dirRef.current);
				return show({ ...step, target: null }, null); // fall back to a centred card
			}
			timer = setTimeout(tick, 100);
		};
		tick();

		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [index, steps, requestMode, go]);

	// Follow the target: the sidebar scrolls, the map flies, layouts change.
	useEffect(() => {
		if (!cur?.target) return undefined;
		let raf;
		const loop = () => {
			const next = measure(document.querySelector(cur.target));
			setBox((prev) => (sameBox(prev, next) ? prev : next));
			raf = requestAnimationFrame(loop);
		};
		raf = requestAnimationFrame(loop);
		return () => cancelAnimationFrame(raf);
	}, [cur]);

	// Interactive steps: watch for the thing the step asked for.
	useEffect(() => {
		if (!cur?.advanceOn || done) return undefined;
		const triggers = [].concat(cur.advanceOn);
		const inside = (e, selector) => e.target instanceof Element && e.target.closest(selector);
		const undo = [];
		const listen = (event, handler) => {
			document.addEventListener(event, handler, true); // capture: runs before the app's own handlers
			undo.push(() => document.removeEventListener(event, handler, true));
		};

		for (const t of triggers) {
			if (t.type === "drag") {
				let from = null;
				listen("pointerdown", (e) => {
					from = inside(e, t.selector) ? { x: e.clientX, y: e.clientY } : null;
				});
				listen("pointerup", (e) => {
					if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 5) setDone(true);
					from = null;
				});
			} else {
				listen(t.event, (e) => inside(e, t.selector) && !(t.ignore && inside(e, t.ignore)) && setDone(true));
			}
		}
		return () => undo.forEach((fn) => fn());
	}, [cur, done]);

	// After a short "Nice!", move on.
	useEffect(() => {
		if (!done) return undefined;
		const timer = setTimeout(() => go(1), ADVANCE_DELAY);
		return () => clearTimeout(timer);
	}, [done, go]);

	// Esc ends the tour on explanation steps. On "Your turn" steps it is left alone,
	// because the app uses Esc to cancel placing a person or the connect tool.
	useEffect(() => {
		const onKey = (e) => e.key === "Escape" && cur && !cur.advanceOn && onEnd();
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [cur, onEnd]);

	// Explanation steps put keyboard focus on the main button; interactive ones leave
	// focus alone so the person can use the control being pointed at.
	useEffect(() => {
		if (cur && !cur.advanceOn) primaryRef.current?.focus({ preventScroll: true });
	}, [cur]);

	// The card's height decides where it can sit.
	useLayoutEffect(() => {
		const h = cardRef.current?.offsetHeight;
		if (h && h !== cardH) setCardH(h);
	});

	// Between steps (waiting for the next target to appear) keep the page dimmed and
	// protected, so the overlay does not flicker away and back.
	if (!cur)
		return (
			<div className="tour-layer">
				<div className="tour-scrim" />
			</div>
		);

	const w = Math.min(CARD_W, vw - EDGE * 2);
	const spotlit = cur.spotlight !== false;
	const hole = spotlit && box ? toHole(box, vw, vh) : null;
	const pos = placeCard({ box: box && toHole(box, vw, vh), placement: cur.placement, w, h: cardH, vw, vh });
	const interactive = Boolean(cur.advanceOn);
	const isLast = index === steps.length - 1;
	const mainLabel = isLast || !interactive ? (cur.cta ?? (isLast ? "Finish" : "Next")) : done ? "Next" : "Skip";

	return (
		<div className="tour-layer">
			{spotlit && !hole && <div className="tour-scrim" />}
			{hole && (
				<>
					{/* Four invisible panels keep clicks away from everything except the target. */}
					<div
						className="tour-block"
						style={{ top: 0, left: 0, width: "100%", height: hole.top }}
					/>
					<div
						className="tour-block"
						style={{ top: hole.top + hole.height, left: 0, width: "100%", height: vh - hole.top - hole.height }}
					/>
					<div
						className="tour-block"
						style={{ top: hole.top, left: 0, width: hole.left, height: hole.height }}
					/>
					<div
						className="tour-block"
						style={{ top: hole.top, left: hole.left + hole.width, width: vw - hole.left - hole.width, height: hole.height }}
					/>
					<div
						className={`tour-hole${interactive && !done ? " is-live" : ""}`}
						style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height }}
					/>
				</>
			)}

			<div
				key={cur.id}
				ref={cardRef}
				className="tour-card"
				role="dialog"
				aria-labelledby="tour-title"
				style={{ left: pos.left, top: pos.top, width: w }}>
				<div
					className="tour-progress"
					aria-hidden="true">
					<span style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
				</div>
				<div className="tour-meta">
					<span>
						Step {index + 1} of {steps.length}
					</span>
					<button
						type="button"
						className="tour-x"
						aria-label="End tour"
						onClick={onEnd}>
						&times;
					</button>
				</div>
				<h2 id="tour-title">{cur.title}</h2>
				<p>{cur.body}</p>
				{cur.hint && (
					<p
						className={`tour-hint${done ? " is-done" : ""}`}
						role="status">
						{done ?
							"✓ Nice, moving on…"
						:	<>
								<strong>Your turn:</strong> {cur.hint}
							</>
						}
					</p>
				)}
				<div className="tour-actions">
					<button
						type="button"
						className="tour-link"
						onClick={onEnd}>
						End tour
					</button>
					<span className="tour-spacer" />
					<button
						type="button"
						className="tour-btn"
						disabled={index === 0}
						onClick={() => go(-1)}>
						Back
					</button>
					<button
						type="button"
						className="tour-btn tour-btn--primary"
						ref={primaryRef}
						onClick={() => go(1)}>
						{mainLabel}
					</button>
				</div>
			</div>
		</div>
	);
}

// --- public component -----------------------------------------------------------------

/**
 * Asks "want a tour?" every time the page loads, and plays the tour on a yes.
 * `launchCount` is bumped by the "?" button to start it again later.
 * `requestMode` switches the visible mode without remembering it, so a refresh
 * still opens the mode the person last chose themselves.
 */
export default function TourGuide({ mode, requestMode, launchCount }) {
	const [phase, setPhase] = useState("asking"); // asking | running | off
	const [steps, setSteps] = useState([]);
	const [runId, setRunId] = useState(0);

	const start = useCallback(() => {
		setSteps(buildSteps(mode));
		setRunId((n) => n + 1);
		setPhase("running");
	}, [mode]);
	const end = useCallback(() => setPhase("off"), []);

	useEffect(() => {
		if (launchCount > 0) start();
		// Only a new click on "?" should start it, not a change of mode.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [launchCount]);

	if (phase === "asking")
		return (
			<TourPrompt
				onYes={start}
				onNo={end}
			/>
		);
	if (phase === "running")
		return (
			<TourRunner
				key={runId}
				steps={steps}
				mode={mode}
				requestMode={requestMode}
				onEnd={end}
			/>
		);
	return null;
}
