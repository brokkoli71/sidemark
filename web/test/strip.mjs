// The continuous strip (row 213): the pages as one strip around the ONE
// current page.
//
// What could break by accident is the hand-over: a page becoming current must
// not move anything on screen, the strip's ends must hold a scroll, the page
// in the middle of the view must win (but not mid-gesture, and not over a page
// you just chose), and a hidden page must not be in the strip.
//
//   node web/test/strip.mjs

import { Surface, STRIP_GAP } from "../src/surface.js";

let checks = 0, failures = 0;
function check(name, got, want) {
  checks++;
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failures++;
    console.error(`  ✗ ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }
}
function ok(name, cond) { check(name, !!cond, true); }

// A Surface with no DOM: the strip's geometry is arithmetic on the view and
// the page sizes, so only the notifications need standing in for.
function strip({ sizes = [[600, 800], [600, 800], [600, 800]], page = 0,
                 hidden = [], cssH = 600, cssW = 800, zoom = 0.5 } = {}) {
  const s = Object.create(Surface.prototype);
  Object.assign(s, {
    continuous: true, zoom, offX: 100, offY: 20, pageIndex: page,
    pageW: sizes[page][0], pageH: sizes[page][1],
    _dims: new Map(sizes.map((d, i) => [i, d])), _dimsFor: "x",
    _stripCache: new Map(), _stripChosen: null, _followTimer: null,
    _pageKey: null, _pageCanvas: null, active: null, textSelection: [],
    changes: [],
    doc: {
      pageCount: sizes.length,
      notes: { isHidden: (i) => hidden.includes(i) },
      pageSize: async (i) => sizes[i],
      strokesFor: () => [],
    },
    clearSelection() {}, _clearSnap() {}, invalidateLayer() {},
    _schedulePageRender() {}, requestDraw() {}, _snapView() {},
    onPageChange(i) { this.changes.push(i); },
  });
  Object.defineProperty(s, "cssH", { value: cssH });
  Object.defineProperty(s, "cssW", { value: cssW });
  return s;
}
const places = (s) => s._stripLayout().map((e) => [e.page, Math.round(e.x), Math.round(e.y)]);

// ── the layout: around the current page, centred on its middle line ─────────
{
  const s = strip({ sizes: [[400, 600], [600, 800], [600, 400]], page: 1 });
  const lay = s._stripLayout();
  check("every page, in order", lay.map((e) => e.page), [0, 1, 2]);
  const [a, b, c] = lay;
  check("the current page sits at its own offsets", [b.x, b.y], [100, 20]);
  check("the page above ends a gap before it", a.y + a.h + STRIP_GAP, b.y);
  check("the page below starts a gap after it", b.y + b.h + STRIP_GAP, c.y);
  check("a narrower page is centred on the same line", a.x + a.w / 2, b.x + b.w / 2);
}

// ── a hidden page is not in the strip, unless it is the one you are on ──────
{
  check("a hidden page is left out", strip({ hidden: [1] })._stripOrder(), [0, 2]);
  check("the current page stays, hidden or not",
        strip({ hidden: [1], page: 1 })._stripOrder(), [0, 1, 2]);
}

// ── becoming current moves NOTHING on screen ─────────────────────────────────
{
  const s = strip({ sizes: [[400, 600], [600, 800], [600, 400]], page: 0 });
  const before = places(s);
  s._switchCurrent(2);
  check("page 2 is current", s.pageIndex, 2);
  check("its size is the current size", [s.pageW, s.pageH], [600, 400]);
  check("every page is where it was", places(s), before);
  check("the notes and sidebar hear about it", s.changes, [2]);
}

// ── the bitmaps trade places rather than being rendered again ───────────────
{
  const s = strip({ page: 0 });
  const mine = { width: 600, height: 800 };
  const theirs = { width: 300, height: 400 };
  s._pageKey = "0@1.000";
  s._pageCanvas = mine;
  s._stripCache.set(1, { scale: 0.5, canvas: theirs, inked: null, inkKey: null });
  s._switchCurrent(1);
  check("the old current page's bitmap goes to the strip", s._stripCache.get(0)?.canvas === mine, true);
  check("the new one's comes out of it", s._pageCanvas === theirs, true);
  check("and counts as showing, so no blurry preview first", s._showingPage(1), true);
}

// ── the ends hold a scroll ───────────────────────────────────────────────────
{
  const s = strip({ page: 0 });
  s.offY = 300;                       // dragged down past the top
  s._clampStrip();
  check("the first page's top stops at the view's top", Math.round(s._stripLayout()[0].y), 0);

  const t = strip({ page: 2 });
  t.offY = -2000;                     // dragged up past the end
  t._clampStrip();
  const last = t._stripLayout().at(-1);
  check("the last page's bottom stops at the view's bottom", Math.round(last.y + last.h), 600);

  const u = strip({ sizes: [[600, 300], [600, 300]], page: 0, zoom: 0.5 });
  u.offY = 0;
  u._clampStrip();
  const lay = u._stripLayout();
  const top = lay[0].y, bottom = lay.at(-1).y + lay.at(-1).h;
  check("a strip shorter than the view is centred", Math.round(top), Math.round(600 - bottom));
}

// ── the page in the middle of the view becomes current ──────────────────────
{
  const s = strip({ page: 0 });
  s.offY = -500;                      // page 1 now spans the middle (y 300)
  s._stripFollow();
  check("the middle page wins", s.pageIndex, 1);

  const g = strip({ page: 0 });
  g.offY = -500;
  g.active = { tool: "pen" };         // mid-stroke
  g._stripFollow();
  check("never in the middle of a gesture", g.pageIndex, 0);
  clearTimeout(g._followTimer);

  const c = strip({ page: 0 });
  c.offY = -500;
  c._stripChosen = c._viewKey();      // you pressed page 0 and have not moved
  c._stripFollow();
  check("a page you chose stays current until the view moves", c.pageIndex, 0);
  c.offY -= 1;
  c._stripFollow();
  check("and the middle page takes over once it does", c.pageIndex, 1);
}

// ── turning a page SCROLLS the strip ─────────────────────────────────────────
{
  const s = strip({ page: 0 });
  s.flipPage(1);
  check("the next page is current", s.pageIndex, 1);
  check("its top is a little below the view's", Math.round(s.offY), 8);
  check("and the page above it is still there", s._stripLayout()[0].page, 0);

  const h = strip({ page: 0, hidden: [1] });
  h.flipPage(1);
  check("a flip steps over a hidden page", h.pageIndex, 2);
}

// ── going to a page you can see does not jump the view ──────────────────────
{
  const s = strip({ page: 0, zoom: 0.25 });   // pages 200 high: all three in view
  const before = places(s);
  await s.setPage(1);
  check("it is made current where it stands", s.pageIndex, 1);
  check("nothing moved", places(s), before);
}

// ── off, the view is one page as it always was ──────────────────────────────
{
  const s = strip({ page: 0 });
  s.continuous = false;
  ok("no strip when the switch is off", !s._isStrip());
}

console.log(`strip: ${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);
