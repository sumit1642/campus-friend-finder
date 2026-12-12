import { useState } from "react";
import SeededApp from "./modes/SeededApp.jsx";
import InteractiveApp from "./modes/InteractiveApp.jsx";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import TourGuide from "./tour/TourGuide.jsx";
const MODE_KEY = "campus-friend-finder:mode";

const MODES = [
	{ key: "seeded", label: "Seeded campus" },
	{ key: "interactive", label: "Interactive" },
];

function loadMode() {
	try {
		const saved = window.localStorage.getItem(MODE_KEY);
		return MODES.some((m) => m.key === saved) ? saved : "seeded";
	} catch {
		return "seeded";
	}
}

/**
 * Two ways to present the project:
 *  - Seeded: the original simulated campus (unchanged).
 *  - Interactive: the tester creates people, profiles and friendships, then runs
 *    BFS, DFS or the score recommender and sees the routes drawn on the map.
 * Switching modes starts the seeded view fresh; the interactive network is kept.
 */
export default function App() {
	const [mode, setMode] = useState(loadMode);
	// Bumped by the "?" button; the tour starts again whenever it changes.
	const [tourRuns, setTourRuns] = useState(0);

	const choose = (next) => {
		setMode(next);
		try {
			window.localStorage.setItem(MODE_KEY, next);
		} catch {
			// Not being able to remember the mode is fine.
		}
	};

	return (
		<>
			<div className="top-right">
				<button
					type="button"
					className="tour-launch"
					aria-label="Take the tour"
					title="Take the tour"
					onClick={() => setTourRuns((n) => n + 1)}>
					?
				</button>
				<div
					className="mode-switch"
					role="group"
					aria-label="Mode">
					{MODES.map((m) => (
						<button
							type="button"
							key={m.key}
							data-tour={`mode-${m.key}`}
							aria-pressed={mode === m.key}
							onClick={() => choose(m.key)}>
							{m.label}
						</button>
					))}
				</div>
			</div>
			{mode === "seeded" ?
				<SeededApp />
			:	<InteractiveApp />}
			{/* Asks "want a tour?" on every page load. The tour switches modes without
			    saving them, so a refresh still opens the mode you chose yourself. */}
			<TourGuide
				mode={mode}
				requestMode={setMode}
				launchCount={tourRuns}
			/>
			<Analytics />
			<SpeedInsights />
		</>
	);
}
