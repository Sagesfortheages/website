// Shared behaviour for the interactive text pages (Gemara, Mishna, Rambam, Tur, Shulchan Aruch...).
//
//   import { initStudyPage } from './study_page.js';
//   initStudyPage({ profiles: { 'Rashi': 'Rashi', 'Kesef Mishna': 'Beis Yosef' } });
//
// profiles maps an area's data-tooltip text to the sage's `person` key (the same key the page's
// click handlers pass to linkToProfile). Areas not listed are highlighted only, with no profile.
//
// It adds:
//  - a colour key built from the highlighted areas themselves (same colours, first-seen order),
//    unless legend: false (for pages that already have one);
//  - a hover card like the Analyze map's: portrait, name and years, and an "Open profile" link.
//    On a phone or tablet the first tap shows the card and a second tap opens the profile.
// The highlighted areas themselves are not changed.

import { supabaseClient } from '../supabase/supabaseClient.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Same profile link as linkToProfile(person, "../discover.html") in global.js
function profileUrl(person) {
    return `../discover.html?selected=${encodeURIComponent(JSON.stringify(person))}&courseModeActive=false`;
}

// Same lookup as discover.js and analyze.js: public_images/sages/<picture>.webp
function portraitUrl(picture) {
    const name = String(picture).replace(/\.webp$/i, '');
    return supabaseClient.storage.from('public_images').getPublicUrl(`sages/${name}.webp`).data.publicUrl;
}

export function initStudyPage({ profiles = {}, legend = true } = {}) {
    const hotspots = [...document.querySelectorAll('.image-container .hotspot')];
    if (!hotspots.length) return;
    if (legend) buildLegend(hotspots, profiles);
    setUpCards(hotspots, profiles);
}

// ---------- Colour key ----------

function buildLegend(hotspots, profiles) {
    const seen = new Map();   // label -> colour
    for (const h of hotspots) {
        const label = h.dataset.tooltip;
        if (label && !seen.has(label)) seen.set(label, getComputedStyle(h).backgroundColor);
    }

    const items = [...seen].map(([label, colour]) =>
        `<div class="commentary-key-item"><span class="commentary-key-dot" style="background:${esc(colour)}"></span><span title="${esc(label)}">${esc(label)}</span></div>`
    ).join('');

    const aside = document.createElement('aside');
    aside.className = 'study-key-side';
    aside.innerHTML = `<section class="commentary-key" aria-label="Key">
        <div class="commentary-key-title">Key</div>
        <div class="commentary-key-grid">${items}</div>
    </section>`;

    // The same "Tap Commentary To Explore" line the Mikraos Gedolos page has under its picture
    const hint = document.createElement('div');
    hint.className = 'study-hint';
    hint.setAttribute('aria-label', 'Tap commentary to explore');
    hint.innerHTML = '<span class="study-hint-icon">☝</span><span>Tap Commentary To Explore</span>';

    // After the picture, inside the page's container: the hint right under it, then the key
    // (beside the picture on wide screens, under the hint on narrow ones)
    hotspots[0].closest('.image-container').after(hint, aside);
}

// ---------- Hover card ----------

function setUpCards(hotspots, profiles) {
    document.body.classList.add('study-cards-on');   // the card replaces the small name tooltip

    const card = document.createElement('div');
    card.className = 'popup study-card';
    card.setAttribute('role', 'tooltip');
    document.body.appendChild(card);

    // Portraits, names and years, keyed by lower-case person (some pages write 'Beis yosef')
    let sages = null;
    supabaseClient.from('sage').select('person, name, birth, passing, picture').then(({ data, error }) => {
        if (error) { console.error('Could not load sage details:', error); return; }
        sages = new Map((data || []).map((s) => [String(s.person).toLowerCase(), s]));
        if (current && card.classList.contains('visible')) fill(current);   // refresh a card already open
    });

    let current = null;      // the hotspot the card is showing
    let hideTimer = null;
    let lastPointer = 'mouse';

    function fill(h) {
        const label = h.dataset.tooltip || '';
        const person = profiles[label];
        if (!person) {
            card.innerHTML = `<div class="study-card-title">${esc(label)}</div>`;
            return;
        }
        const s = sages?.get(person.toLowerCase());
        // When the area is named after the author (Tur, Bach, Rashi), show his full name.
        // When it's a sefer with a different name (Darchei Moshe, Kesef Mishna), show his title (Rema, Beis Yosef).
        const title = s?.person ?? person;
        const name = title.toLowerCase() === label.toLowerCase()
            ? (s?.name && s.name !== label ? s.name : '')
            : title;
        const years = s && (s.birth || s.passing) ? `${s.birth ?? '?'}–${s.passing ?? '?'}` : '';
        // No picture on file, or it fails to load: say so, as the Analyze map does
        const portrait = s?.picture
            ? `<img src="${esc(portraitUrl(s.picture))}" alt="Portrait of ${esc(name || label)}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><span class="hover-noportrait" style="display:none">No portrait available</span>`
            : `<span class="hover-noportrait">${sages ? 'No portrait available' : ''}</span>`;
        card.innerHTML = `<div class="hover-sage">
                ${portrait}
                <div><span class="study-card-title">${esc(label)}</span>${name ? '<br>' + esc(name) : ''}${years ? '<br>' + esc(years) : ''}</div>
            </div>
            <a class="hover-profile" href="${esc(profileUrl(person))}">Open profile →</a>`;
    }

    function show(h, x, y) {
        clearTimeout(hideTimer);
        current = h;
        fill(h);
        card.classList.add('visible');
        // Beside the pointer, kept inside the window
        const gap = 14, pad = 8;
        const r = card.getBoundingClientRect();
        let left = x + gap, top = y + gap;
        if (left + r.width > innerWidth - pad) left = x - gap - r.width;
        if (top + r.height > innerHeight - pad) top = y - gap - r.height;
        card.style.left = `${Math.max(pad, left)}px`;
        card.style.top = `${Math.max(pad, top)}px`;
    }

    function hide() {
        clearTimeout(hideTimer);
        card.classList.remove('visible');
        current = null;
    }
    const hideSoon = () => { clearTimeout(hideTimer); hideTimer = setTimeout(hide, 250); };

    // Mouse: show on hover. The card stays open while the pointer is on it, so the link can be clicked.
    for (const h of hotspots) {
        h.addEventListener('pointerenter', (e) => {
            if (e.pointerType === 'mouse' && h !== current) show(h, e.clientX, e.clientY);
            else if (e.pointerType === 'mouse') clearTimeout(hideTimer);
        });
        h.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hideSoon(); });
    }
    card.addEventListener('pointerenter', () => clearTimeout(hideTimer));
    card.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hideSoon(); });

    // Touch: the first tap on an area shows its card; a second tap on the same commentary opens the profile.
    // (A mouse click still goes straight to the profile, as before.)
    document.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType; }, true);
    document.addEventListener('click', (e) => {
        if (card.contains(e.target)) return;
        const h = e.target.closest && e.target.closest('.hotspot');
        if (!h || !hotspots.includes(h)) { if (lastPointer !== 'mouse') hide(); return; }
        if (lastPointer === 'mouse') return;
        const same = current && current.dataset.tooltip === h.dataset.tooltip && card.classList.contains('visible');
        if (same && profiles[h.dataset.tooltip]) return;   // second tap: let the page's own link run
        e.preventDefault();
        e.stopPropagation();
        show(h, e.clientX, e.clientY);
    }, true);

    // The card is fixed to the window, so close it when the page scrolls or resizes
    addEventListener('scroll', hide, { passive: true });
    addEventListener('resize', hide);
}
