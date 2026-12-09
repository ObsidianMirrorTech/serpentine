/**
 * Encyclopedia: in-game asset catalogue overlay. Fully registry-driven:
 * entries come from src/defs/ (one file per entity, assembled by
 * tools/gen-registry.mjs), so adding an entity file + re-running the
 * generator is all it takes to appear here.
 *
 * Object entries render through the SHARED item-art spec
 * (src/view/item-art.js) — the same source the arena renderer extrudes — so
 * an icon can never drift from what spawns in the game. Entries with custom
 * previews carry their own draw() in their def file.
 *
 * Blurbs are hybrid: authored prose plus a stats line pulled live from the
 * sim tuning tables, so displayed numbers can never go stale.
 *
 * Layout: no scrollable sections. Entries paginate per tab with ‹ › arrows
 * (fixed page size keeps the grid viewport-sized at any window size) and
 * preview canvases re-fit to devicePixelRatio on open and on resize.
 * @module ui/encyclopedia
 */

import { drawItemIcon } from '../view/item-art.js';
import { ENTITY_DEFS, ENCY_CATEGORIES as CATEGORY_META } from '../defs/index.js';

/** Entries per page — keeps the grid viewport-sized without scrolling. */
const PAGE_SIZE = 4;

/** Shared-spec icon wrapper: the encyclopedia draws exactly what the game spawns. */
const icon = (kind) => (ctx, w, h, t) => drawItemIcon(ctx, w, h, t, kind);

/**
 * Derive the display catalogue from the entity registry.
 * @type {Array<{id:string, label:string, entries:Array<{id:string, name:string, blurb:string, stats:(string|null), draw:(ctx:CanvasRenderingContext2D, w:number, h:number, t:number)=>void}>}>}
 */
export const ENCY_CATEGORIES = CATEGORY_META.map((cat) => ({
  id: cat.id,
  label: cat.label,
  entries: ENTITY_DEFS
    .filter((d) => d.category === cat.id)
    .map((d) => ({
      id: d.id,
      name: d.name,
      blurb: d.blurb,
      stats: typeof d.stats === 'function' ? d.stats() : null,
      draw: d.draw ?? icon(d.art),
    })),
}));

/**
 * Builds and drives the encyclopedia overlay. Expects the overlay markup
 * (#overlay-encyclopedia with #ency-tabs and #ency-grid) to exist.
 */
export class Encyclopedia {
  /** @param {Document} doc */
  constructor(doc) {
    this.doc = doc;
    this.el = doc.getElementById('overlay-encyclopedia');
    this.elTabs = doc.getElementById('ency-tabs');
    this.elGrid = doc.getElementById('ency-grid');
    this.cat = 0;
    this.page = 0;
    this._raf = 0;
    this._cards = [];
    this._built = false;
    this._pager = null;
    this._prevBtn = null;
    this._nextBtn = null;
    this._counter = null;
    this._onResize = () => this._fitCanvases();
  }

  /** Populate tabs once (data-driven), then show the current category. */
  open() {
    if (!this.el || !this.elTabs || !this.elGrid) return;
    if (!this._built) {
      ENCY_CATEGORIES.forEach((cat, i) => {
        const btn = this.doc.createElement('button');
        btn.type = 'button';
        btn.className = 'toggle ency-tab';
        btn.textContent = cat.label;
        btn.addEventListener('click', () => {
          this._showCategory(i);
          btn.blur();
        });
        this.elTabs.appendChild(btn);
      });
      this._buildPager();
      this._built = true;
    }
    this._showCategory(this.cat);
    globalThis.addEventListener?.('resize', this._onResize);
    this._startLoop();
  }

  close() {
    this._stopLoop();
    globalThis.removeEventListener?.('resize', this._onResize);
  }

  /** ‹ page-counter › pager row, inserted directly below the grid. */
  _buildPager() {
    const pager = this.doc.createElement('div');
    pager.className = 'ency-pager';
    const mk = (glyph, label, fn) => {
      const b = this.doc.createElement('button');
      b.type = 'button';
      b.className = 'toggle ency-page-btn';
      b.textContent = glyph;
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => { fn(); b.blur(); });
      return b;
    };
    this._prevBtn = mk('‹', 'Previous page', () => this._turnPage(-1));
    this._counter = this.doc.createElement('span');
    this._counter.className = 'ency-counter';
    this._nextBtn = mk('›', 'Next page', () => this._turnPage(1));
    pager.appendChild(this._prevBtn);
    pager.appendChild(this._counter);
    pager.appendChild(this._nextBtn);
    this.elGrid.after(pager);
    this._pager = pager;
  }

  _turnPage(delta) {
    const pages = this._pageCount();
    const next = this.page + delta;
    if (next < 0 || next >= pages) return;
    this.page = next;
    this._renderPage();
  }

  _pageCount() {
    return Math.max(1, Math.ceil(ENCY_CATEGORIES[this.cat].entries.length / PAGE_SIZE));
  }

  _showCategory(i) {
    this.cat = i;
    this.page = 0;
    const tabs = this.elTabs.querySelectorAll('.ency-tab');
    tabs.forEach((tab, j) => tab.classList.toggle('active', j === i));
    this._renderPage();
  }

  /** Render the current category page into the grid and update the pager. */
  _renderPage() {
    this.elGrid.textContent = '';
    this._cards = [];
    const entries = ENCY_CATEGORIES[this.cat].entries;
    const start = this.page * PAGE_SIZE;
    for (const entry of entries.slice(start, start + PAGE_SIZE)) {
      const card = this.doc.createElement('div');
      card.className = 'ency-entry';
      const cv = this.doc.createElement('canvas');
      cv.width = 120;
      cv.height = 120;
      cv.className = 'ency-preview';
      cv.setAttribute('aria-label', `${entry.name} preview`);
      const name = this.doc.createElement('div');
      name.className = 'ency-name';
      name.textContent = entry.name;
      const blurb = this.doc.createElement('div');
      blurb.className = 'ency-blurb';
      blurb.textContent = entry.blurb;
      card.appendChild(cv);
      card.appendChild(name);
      card.appendChild(blurb);
      if (entry.stats) {
        const stats = this.doc.createElement('div');
        stats.className = 'ency-stats';
        stats.textContent = entry.stats;
        card.appendChild(stats);
      }
      this.elGrid.appendChild(card);
      this._cards.push({ draw: entry.draw, ctx: cv.getContext('2d'), cv, scale: 1 });
    }
    const pages = this._pageCount();
    this._counter.textContent = `${this.page + 1} / ${pages}`;
    this._prevBtn.disabled = this.page === 0;
    this._nextBtn.disabled = this.page >= pages - 1;
    this._pager.style.visibility = pages > 1 ? 'visible' : 'hidden';
    this._fitCanvases();
    this._paint(0); // draw one frame immediately (covers suspended-rAF tabs)
  }

  /** Size each canvas backing store to its CSS box × devicePixelRatio. */
  _fitCanvases() {
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    for (const c of this._cards) {
      const cssPx = c.cv.clientWidth || 120;
      const px = Math.max(60, Math.round(cssPx * dpr));
      if (c.cv.width !== px) {
        c.cv.width = px;
        c.cv.height = px;
      }
      // Draw in a fixed 120-unit space; scale the context to the backing store.
      c.scale = c.cv.width / 120;
    }
  }

  _paint(t) {
    for (const c of this._cards) {
      if (!c.ctx) continue;
      c.ctx.setTransform(c.scale, 0, 0, c.scale, 0, 0);
      c.ctx.clearRect(0, 0, 120, 120);
      c.draw(c.ctx, 120, 120, t);
    }
  }

  _startLoop() {
    if (this._raf) return;
    const step = () => {
      this._paint(performance.now() / 1000);
      this._raf = requestAnimationFrame(step);
    };
    this._raf = requestAnimationFrame(step);
  }

  _stopLoop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }
}
