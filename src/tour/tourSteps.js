// The workflow tour, as plain data. The UI that plays it is in TourGuide.jsx.
//
// Each step is an object:
//   id          unique name
//   mode        "seeded" | "interactive": the tour switches to this mode if needed
//   target      CSS selector of the thing to point at (omit for a centred card)
//   spotlight   false = do not dim the page or block clicks (used when the user
//               has to work on the map itself)
//   placement   preferred side for the card: right | left | bottom | top | corner (bottom-left inside the target)
//   title, body the text
//   hint        what the user should do. When there is one, the step is
//               "interactive": it waits for advanceOn, then moves on by itself.
//   advanceOn   { event, selector, ignore? }  advance when that DOM event happens inside
//               the selector (and not inside `ignore`), or { type: "drag", selector } for a drag that really moves,
//               or an array of these (any one is enough)
//   optional    skip the step quietly if its target is not on screen
//   skip        (env) => boolean, skip the step
//   cta         label for the main button on info steps
//
// title, body, hint, advanceOn and skip may also be functions of `env`, a small
// snapshot of what is on screen when the step starts (see getEnv). That is how the
// demo-network step avoids wiping a network the person already built.
//
// Targets are `data-tour="..."` attributes on the real components, so restyling
// the app does not break the tour.

const q = (name) => `[data-tour="${name}"]`;

export function getEnv() {
	return {
		// The chip row only renders once at least one person exists.
		hasPeople: Boolean(document.querySelector(q("people-chips"))),
	};
}

const FIELDS = ["title", "body", "hint", "advanceOn", "skip"];

export function resolveStep(step, env) {
	const out = { ...step };
	for (const f of FIELDS) if (typeof step[f] === "function") out[f] = step[f](env);
	return out;
}

// --- Seeded campus -----------------------------------------------------------

const SEEDED = [
	{
		id: "welcome",
		mode: "seeded",
		title: "Welcome to Campus Friend Finder",
		body: "A live map of nearby students, ranked as friend suggestions. This tour takes a couple of minutes and uses the real controls. When a step says “Your turn”, try it and the tour moves on by itself, or press Skip.",
		cta: "Let’s go",
	},
	{
		id: "move",
		mode: "seeded",
		target: ".stage",
		spotlight: false,
		placement: "corner",
		title: "That’s you on the map",
		body: "The blue pin is you. Teal dots with a label are your top three suggestions, and the dashed rings mark a third, two thirds and the full search radius.",
		hint: "Click anywhere on the map, or drag the blue pin, to move yourself.",
		advanceOn: [
			// Anywhere on the map except its own zoom and attribution controls.
			{ event: "click", selector: ".leaflet-container", ignore: ".leaflet-control" },
			{ type: "drag", selector: ".me-pin" },
		],
	},
	{
		id: "profile",
		mode: "seeded",
		target: q("seeded-you"),
		placement: "right",
		title: "Tell it about you",
		body: "Department, year and interests all feed the ranking: students who share them with you score higher.",
		hint: "Toggle one of your interests.",
		advanceOn: { event: "click", selector: `${q("seeded-you")} .chip` },
	},
	{
		id: "radius",
		mode: "seeded",
		target: q("seeded-radius"),
		placement: "right",
		title: "Set how far to look",
		body: "Only students inside this radius are suggested. The list and the map update as you change it.",
		hint: "Drag the slider.",
		advanceOn: { event: "change", selector: `${q("seeded-radius")} input` },
	},
	{
		id: "suggestions",
		mode: "seeded",
		target: `${q("seeded-suggestions")} .card`,
		optional: true,
		placement: "right",
		title: "Your ranked suggestions",
		body: "Each card has a score out of 100. The coloured bar splits it into Nearby, Mutual friends, Interests and Department and year.",
		hint: "Click the card to fly to that student on the map.",
		advanceOn: { event: "click", selector: `${q("seeded-suggestions")} .card-main` },
	},
	{
		id: "add-friend",
		mode: "seeded",
		target: `${q("seeded-suggestions")} .add`,
		optional: true,
		placement: "right",
		title: "Send a friend request",
		body: "The request is accepted after about a second, and your mutual-friend scores update straight away.",
		hint: "Press Add friend.",
		advanceOn: { event: "click", selector: `${q("seeded-suggestions")} .add` },
	},
	{
		id: "bridge",
		mode: "seeded",
		target: q("mode-interactive"),
		placement: "bottom",
		title: "Now try the other mode",
		body: "Interactive mode lets you build your own friendship network and watch BFS, DFS and the score recommender work on it.",
		hint: "Click “Interactive”.",
		advanceOn: { event: "click", selector: q("mode-interactive") },
	},
];

// --- Interactive -------------------------------------------------------------

const INTERACTIVE = [
	{
		id: "interactive-intro",
		mode: "interactive",
		title: "Interactive mode",
		body: "Here you build the network yourself: add people, connect friends, then run BFS, DFS or Score and watch the search happen step by step.",
		cta: "Show me",
	},
	{
		id: "demo",
		mode: "interactive",
		target: q("load-demo"),
		placement: "right",
		title: (env) => (env.hasPeople ? "Your network" : "Start with some people"),
		body: (env) =>
			env.hasPeople ?
				"You already have people saved in this browser, so the tour won’t load the demo network: that would replace them. It’s always one click away here, with 10 people set up so BFS and DFS visibly disagree."
			:	"The demo network has 10 people arranged so BFS and DFS find visibly different routes.",
		hint: (env) => (env.hasPeople ? null : "Press “Load demo network”."),
		advanceOn: (env) => (env.hasPeople ? null : { event: "click", selector: q("load-demo") }),
	},
	{
		id: "add-person",
		mode: "interactive",
		target: q("add-form"),
		placement: "right",
		title: "Add a person",
		body: "Fill in a name, department, year and interests, press “Place on map”, then click the map to drop them. A random person arrives already linked to one or two others.",
		hint: "Press “Add random person”.",
		advanceOn: { event: "click", selector: q("add-random") },
	},
	{
		id: "connect-tool",
		mode: "interactive",
		target: q("tool-connect"),
		placement: "bottom",
		title: "Connect friends",
		body: "Friendships are the paths BFS and DFS walk along. This tool links two people.",
		hint: "Click “Connect friends”.",
		advanceOn: { event: "click", selector: q("tool-connect") },
	},
	{
		id: "connect-map",
		mode: "interactive",
		target: ".stage",
		spotlight: false,
		placement: "corner",
		title: "Link two people",
		body: "Click one person on the map, then another, to make them friends. Click the same pair again to unfriend. Dragging people to new spots works in the other tool.",
		hint: "Link two people, then switch back to “Move & select”.",
		advanceOn: { event: "click", selector: q("tool-select") },
	},
	{
		// Only shown when the map is still empty, so skipping the demo does not silently
		// drop the person past every algorithm step.
		id: "need-people",
		mode: "interactive",
		target: q("load-demo"),
		placement: "right",
		skip: (env) => env.hasPeople,
		title: "The algorithms need people",
		body: "The BFS, DFS and Score controls appear as soon as someone is on the map. Load the demo network to see them.",
		hint: "Press “Load demo network”.",
		advanceOn: { event: "click", selector: q("load-demo") },
	},
	{
		id: "viewpoint",
		mode: "interactive",
		target: q("viewpoint"),
		optional: true,
		placement: "right",
		title: "Pick a point of view",
		body: "Every search runs from one person’s side. The person marked ★ in the list is the current viewpoint.",
		hint: "Choose someone, or press Skip to keep the current person.",
		advanceOn: { event: "change", selector: `${q("viewpoint")} select` },
	},
	{
		id: "algorithm",
		mode: "interactive",
		target: q("algo-picker"),
		optional: true,
		placement: "right",
		title: "Choose an algorithm",
		body: "BFS goes level by level, so routes are always the shortest. DFS follows one chain as deep as it can, so routes can wind. Score ranks nearby people by distance, mutual friends, interests and department.",
		hint: "Click each algorithm and watch the list and map change.",
		advanceOn: { event: "click", selector: `${q("algo-picker")} button` },
	},
	{
		id: "filters",
		mode: "interactive",
		target: q("hops"),
		optional: true,
		placement: "right",
		title: "Narrow the search",
		body: "BFS and DFS use a hop limit (2 hops means friends of friends). Score uses a distance radius instead. The slider below it filters by how much someone has in common with the viewpoint.",
		hint: "Drag this slider.",
		advanceOn: { event: "change", selector: `${q("hops")} input` },
	},
	{
		id: "play",
		mode: "interactive",
		target: q("stepper"),
		optional: true,
		placement: "right",
		title: "Watch it run",
		body: "Play steps through the search. Visited people are numbered in the order the algorithm found them. You can also pause, step with Back and Next, or scrub the slider.",
		hint: "Press the Play button (it reads Replay once a search has finished).",
		advanceOn: { event: "click", selector: q("play") },
	},
	{
		id: "results",
		mode: "interactive",
		target: q("results"),
		optional: true,
		placement: "right",
		title: "Your possible friends",
		body: "Each card shows the route from the viewpoint person, as “You → friend → them”. A winding DFS route gets a warning saying how much longer it is than the shortest.",
		hint: "Click a result to draw its route on the map.",
		advanceOn: { event: "click", selector: `${q("results")} .card-main` },
	},
	{
		id: "finish",
		mode: "interactive",
		title: "You’re all set",
		body: "That’s the whole workflow: build a network, pick a viewpoint, run an algorithm, follow the routes. You can reopen this tour any time with the ? button at the top right.",
		cta: "Finish",
	},
];

// Start from the mode the person is in. From the seeded view the tour carries on
// into the interactive one; from the interactive view it only covers that.
export function buildSteps(mode) {
	return mode === "interactive" ? INTERACTIVE : [...SEEDED, ...INTERACTIVE];
}
