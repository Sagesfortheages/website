// analyzeSages.js
import { loadAllSages } from './supabase/sagesWithNames.js';
import { trackPageView } from './supabase/supabaseFunctions.js';
import { supabaseClient } from './supabase/supabaseClient.js';


// ===================== GLOBAL VARIABLES =====================
let sages = [];
let selectedBackgrounds = [];
let currentSort = 'chronological'; // Default sort method
const infoText = `This page contains a timeline of each sage. They are color coded by background. <br><br> Hover over a rectangle to find out more about a person. <br><br>You can filter the timeline by clicking on one or more of the background buttons. <br><br>You can also toggle between chronological and alphabetical order using the buttons at the top. <br><br> Click on a bar or a name to see a mini profile, with a link to the full profile.`
document.getElementById('info-button').addEventListener('click', function () {
    startTour()
})
let popup, popupMessage;
let allPeople = [];

let lastSortedSages = [];
let lastYScale = null;
let lastMarginTop = 20; // matches renderChart margin.top

// ===================== INITIALIZATION =====================
async function initializeSages() {

    const page = await trackPageView();
    // if(page.isFirstVisit) {
    //     startTour()
    // }
    sages = await loadAllSages();

    // Filter out sages missing birth or passing
    sages = sages.filter(sage => sage.birth != null && sage.passing != null);

        document
      .getElementById("search-input")
      .addEventListener("input", function (event) {
        handleInput(event, sages);
      });

    allPeople = [
      ...new Map(sages.map((item) => [item["person"], item])).values(),
    ];
    allPeople.sort((a, b) => a.person.localeCompare(b.person));

    renderChart();
    miniReady = loadMiniProfileData();   // in the background, so the timeline doesn't wait for it

    const params = new URLSearchParams(window.location.search);
    const personFromUrl = params.get("person");

    if (personFromUrl) {
    const searchInput = document.getElementById("search-input");

    if (searchInput) {
        searchInput.value = personFromUrl;
    }

    scrollToPerson(personFromUrl);
    }
}

// ===================== FILTERING & SORTING =====================
function filterByBackground(background) {
    const index = selectedBackgrounds.indexOf(background);
    const button = d3.select(`[data-background='${background}']`);

    if (index > -1) {
        selectedBackgrounds.splice(index, 1);
        button.classed('active', false).classed('filter-clicked', false);
    } else {
        selectedBackgrounds.push(background);
        button.classed('active', true).classed('filter-clicked', true);
    }

    renderChart();   // also refreshes the "who was alive" list for the new filter
}

function getFilteredSages() {
    if (selectedBackgrounds.length > 0) {
        return sages.filter(d => selectedBackgrounds.includes(d.background));
    }
    return sages;
}

function sortData(method) {
    currentSort = method;
    renderChart();
}

function sortChronological(data) {
    return data.sort((a, b) => a.birth - b.birth);
}

function sortAlphabetical(data) {
    return data.sort((a, b) => a.person.localeCompare(b.person));
}

// ===================== MINI PROFILE =====================
// Portrait, years and a profile link: like hovering a marker on the Analyze map, but without a city
let pictureByPerson = new Map();
let miniReady = Promise.resolve();

async function loadMiniProfileData() {
    const { data, error } = await supabaseClient.from('sage').select('person, picture');
    if (error) console.error('Could not load portraits:', error);
    pictureByPerson = new Map((data || []).map(s => [s.person, s.picture]));
}

function esc(text) {
    return String(text ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
}

// Same lookup as discover.js: public_images/sages/<picture>.webp, with a generic portrait if none
function portraitUrl(picture) {
    const name = picture ? String(picture).replace(/\.webp$/i, '') : 'sage';
    return supabaseClient.storage.from('public_images').getPublicUrl(`sages/${name}.webp`).data.publicUrl;
}

function profileUrl(person) {
    let url = `discover.html?selected=${encodeURIComponent(JSON.stringify(person))}&courseModeActive=false`;
    if (new URLSearchParams(window.location.search).get('preview') === '1') url += '&preview=1';
    return url;
}

function miniProfileHtml(d) {
    return `<div class="hover-sage">
        <img src="${esc(portraitUrl(pictureByPerson.get(d.person)))}" alt="" onerror="this.onerror=null;this.src='Pictures/sage.webp'">
        <div><strong>${esc(d.person)}</strong><br>${esc(d.birth)}–${esc(d.passing)}</div>
    </div>
    <a class="hover-profile" href="${esc(profileUrl(d.person))}">Open profile →</a>`;
}

// ===================== POPUPS =====================
let pinnedSage = null;   // the sage whose mini profile was opened by a click; it stays until closed

function showMiniProfile(d, event) {
  pinnedSage = d;
  placePopup(miniProfileHtml(d), d, event);
  // Clicked before the portraits arrived? Fill it in when they do.
  miniReady.then(() => { if (pinnedSage === d) placePopup(miniProfileHtml(d), d, event); });
}

function showPopup(d, event) {
  if (pinnedSage) return;   // moving the mouse doesn't replace an open mini profile

  let content = `
    <div class="popup-header" style="font-weight: bold; border-bottom: 1px solid rgba(110, 85, 55, 0.26); margin-bottom: 1px; padding-bottom: 5px;">${d.person}</div>
    <div class="popup-dates">${d.birth} - ${d.passing}</div>
  `;

  if (d.description) {
    content += `<div class="popup-description" style="margin-top: 8px;">${d.description}</div>`;
  }

  placePopup(content, d, event);
}

function placePopup(content, d, event) {
  if (!popup || !popupMessage) return;
  if (popupMessage.dataset.html !== content) {   // don't reload the portrait when nothing changed
    popupMessage.innerHTML = content;
    popupMessage.dataset.html = content;
  }
  popup.style.background = `linear-gradient(135deg, #fff8e6 60%, ${getColor(d.background)} 100%)`;

  // show for measuring, but keep invisible
  popup.classList.add("visible");
  popup.style.visibility = "hidden";

  const rect = popup.getBoundingClientRect();

  const gap = 10;      // distance from cursor
  const pad = 12;      // distance from screen edge

  const vx0 = pad;
  const vy0 = pad;
  const vx1 = window.innerWidth - rect.width - pad;
  const vy1 = window.innerHeight - rect.height - pad;

  // cursor position in viewport coordinates
  const cx = event.clientX;
  const cy = event.clientY;

  // default: right + above
  let left = cx + gap;
  let top  = cy - rect.height - gap;

  // flip horizontally if it would go off the right edge
  if (left > window.innerWidth - rect.width - pad) {
    left = cx - rect.width - gap; // left side of cursor
  }

  // flip vertically if it would go off the top edge
  if (top < pad) {
    top = cy + gap; // below cursor
  }

  // final clamp (just in case)
  left = Math.min(Math.max(left, vx0), vx1);
  top  = Math.min(Math.max(top,  vy0), vy1);

  // convert viewport coords to page coords
  popup.style.left = (left + window.scrollX) + "px";
  popup.style.top  = (top + window.scrollY) + "px";

  popup.style.visibility = "visible";
}



function hidePopup() {
    pinnedSage = null;
    if (!popup) return;
    popup.classList.remove('visible');
}

// ---------------- Your existing functions (unchanged) ----------------
function handleInput(event, markers, searchValue = null) {
  if (event.inputType !== undefined) {
    searchValue = event.target.value.trim().toLowerCase();
  }

  console.log(allPeople)

  const searchResults = markers.filter(
    (marker) =>
      (marker.person || "").toLowerCase().includes(searchValue) ||
      (marker.sage_aka || []).some(akaObj => 
  akaObj.aka.toLowerCase().includes(searchValue)
) ||
      (marker.name || "").toLowerCase().includes(searchValue)
  );

  const uniqueSearchResults = [
    ...new Map(searchResults.map((item) => [item["person"], item])).values(),
  ];

  const suggestionsList = document.getElementById("search-results");
  suggestionsList.style.padding = "0vmin 0vmin 1vmin 0vmin"
  suggestionsList.innerHTML = "";

  uniqueSearchResults.forEach((result) => {
    const li = document.createElement("li");
    li.textContent = result.person;
    li.classList.add("clickable");
    li.addEventListener("click", () => {
  suggestionsList.innerHTML = "";
  scrollToPerson(result.person);
  document.getElementById('search-input').value = "";
  suggestionsList.style.padding = "0vmin 0vmin 0vmin 0vmin"
});

    suggestionsList.appendChild(li);
  });

  if (!searchValue) {
    suggestionsList.innerHTML = "";
    suggestionsList.style.padding = "0";
    return;
  }

  // Nothing matched (e.g. a misspelling like "rambm"): suggest the closest name.
  // (This used a list called uniqueNames that never existed, so it crashed and showed nothing.)
  if (uniqueSearchResults.length === 0) {
    // Score every sage by its closest name (main name counts slightly better than other names),
    // then offer the three best, so a near-tie doesn't hide the sage the student meant.
    const scored = allPeople.map(p => {
      const main = [p.person, p.name].filter(Boolean).map(n => levenshteinDistance(searchValue, n.toLowerCase()));
      const other = (p.sage_aka || []).map(a => levenshteinDistance(searchValue, String(a.aka).toLowerCase()) + 0.5);
      return { p, score: Math.min(...main, ...other) };
    }).sort((a, b) => a.score - b.score);
    // Only suggest names nearly as close as the best one (no far-off extras)
    const best = scored[0]?.score ?? Infinity;
    scored.filter(s => s.score < best + 0.5).slice(0, 3).forEach(({ p }) => {
      const li = document.createElement("li");
      li.textContent = `Did you mean ${p.person}?`;
      li.classList.add("clickable");
      li.addEventListener("click", () => {
        suggestionsList.innerHTML = "";
        suggestionsList.style.padding = "0";
        document.getElementById('search-input').value = "";
        scrollToPerson(p.person);
      });
      suggestionsList.appendChild(li);
    });
  }
}

// ===================== ERAS, ZOOM AND "WHO WAS ALIVE" =====================
// The traditional eras of rabbinic history. The boundaries are approximate and scholars place them
// differently. The eras also describe a role and a place, not only years, so a sage can live during
// the "Geonim" years and still be counted as a Rishon. Each note is shown when its name is tapped.
const ERAS = [
    { name: 'Geonim', from: 589, to: 1038,
      note: '<b>Geonim</b> (about 589–1038): the heads of the great yeshivos of Sura and Pumbedisa in Babylonia. The era is often said to end with the death of R Hai Gaon in 1038. ' +
            'An era is about role and place, not only years: Rabbeinu Gershom in Germany and Rabbeinu Chananel in North Africa lived in these years, but they are counted among the <b>Rishonim</b>.' },
    { name: 'Rishonim', from: 1038, to: 1500,
      note: '<b>Rishonim</b> ("the early ones", about 1000s–1500): the great commentators and halachic authorities after the Geonim, such as Rashi, the Rif and the Rambam. ' +
            'Scholars end this era at different points, such as the Expulsion from Spain (1492) or the Shulchan Aruch (1563).' },
    { name: 'Acharonim', from: 1500, to: 2100,
      note: '<b>Acharonim</b> ("the later ones", from about 1500): the authorities after the Rishonim, often counted from the time of the Shulchan Aruch (1563). ' +
            'The years shown on the chart are approximate.' }
];
const FULL_RANGE = [880, 2000];
const ZOOMS = [
    { label: 'All years', range: FULL_RANGE },
    { label: 'Up to 1200', range: [880, 1200] },
    { label: '1200–1500', range: [1200, 1500] },
    { label: '1500–1800', range: [1500, 1800] },
    { label: '1800–2000', range: [1800, 2000] }
];
const isPhone = () => window.innerWidth <= 768;
// Phones open on one period so the bars are wide enough to read; "All years" is one tap away
let zoomRange = isPhone() ? ZOOMS[2].range : FULL_RANGE;
let cardSage = null;           // the sage shown in the phone card
let aliveYear = null;          // the year picked on the slider, or null while it's off
let lastX = null;

const isAlive = (d, year) => d.birth <= year && year <= d.passing;

// ===================== CHART RENDERING =====================
function renderChart() {
    // On phones each name sits above its bar, so the timeline gets nearly the whole width
    const phone = isPhone();
    const leftMarginBase = phone ? 14 : window.innerWidth / 100 * 20;
    const rightMarginBase = phone ? 20 : window.innerWidth / 100 * 5;   // room for the last year on the axis
    const margin = { top: 20, right: rightMarginBase, bottom: 40, left: leftMarginBase };
    const width = window.innerWidth - margin.left - margin.right;
    const [from, to] = zoomRange;

    // When zoomed, only show sages whose lives overlap those years
    const filteredSages = getFilteredSages().filter(d => d.passing >= from && d.birth <= to);
    const rowHeight = phone ? 40 : 25;   // phone rows hold a name and a bar, and are big enough to tap
    const height = Math.max(filteredSages.length * rowHeight, rowHeight);

    // Remove old drawings
    d3.select("#chart").select("svg").remove();
    d3.select("#x-axis-svg").selectAll("*").remove();

    // Apply sorting
    let sortedSages = [...filteredSages];
    if (currentSort === 'chronological') sortedSages = sortChronological(sortedSages);
    else if (currentSort === 'alphabetical') sortedSages = sortAlphabetical(sortedSages);

    // With all years showing on a phone, start the axis earlier so the narrow Geonim band has room for its name
    const domain = phone && zoomRange === FULL_RANGE ? [820, to] : zoomRange;
    const lo = domain[0];
    const x = d3.scaleLinear().domain(domain).range([0, width]);
    const y = d3.scaleBand().domain(sortedSages.map(d => d.person)).range([0, height]).padding(phone ? 0 : 0.3);

    // ✅ save for scrolling later
    lastSortedSages = sortedSages;
    lastYScale = y;
    lastMarginTop = margin.top;
    lastX = x;

    const svgRoot = d3.select("#chart")
        .append("svg")
        .attr("class", "timeline-svg")
        .attr("width", width + margin.left + margin.right)
        .attr("height", height + margin.top + margin.bottom);

    // Bars that start before or end after the zoomed years are cut off at the edges
    svgRoot.append("defs").append("clipPath").attr("id", "plot-clip")
        .append("rect").attr("x", 0).attr("y", -margin.top)
        .attr("width", width).attr("height", height + margin.top + margin.bottom);

    const svg = svgRoot
        .append("g")
        .attr("class", "plot")
        .attr("transform", `translate(${margin.left},${margin.top})`);

    // Era bands, behind everything else
    svg.append("g")
        .attr("class", "era-bands")
        .attr("clip-path", "url(#plot-clip)")
        .selectAll("rect")
        .data(ERAS)
        .enter()
        .append("rect")
        .attr("class", (d, i) => `era-band era-${i}`)
        .attr("x", d => x(Math.max(d.from, lo)))
        .attr("width", d => Math.max(0, x(Math.min(d.to, to)) - x(Math.max(d.from, lo))))
        .attr("y", -margin.top)
        .attr("height", height + margin.top);

    // Grid lines
    svg.append("g")
        .attr("class", "grid")
        .call(d3.axisBottom(x).tickSize(height).tickFormat(""));

    // Names: beside the bars, or above them on phones
    if (phone) {
        svg.append("g")
            .attr("class", "y-axis")
            .selectAll("text")
            .data(sortedSages.map(d => d.person))
            .enter()
            .append("text")
            .attr("class", "y-label")
            .attr("x", 0)
            .attr("y", d => y(d) + 16)
            .text(d => d)
            // Dates beside the name: a bar cut off at the edge of the period would look like a very short life
            .append("tspan")
            .attr("class", "y-dates")
            .attr("dx", 6)
            .text((d, i) => `${sortedSages[i].birth}–${sortedSages[i].passing}`);
    } else {
        svg.append("g")
            .attr("class", "y-axis")
            .call(d3.axisLeft(y).tickSize(0))
            .selectAll("text")
            .attr("class", "y-label")
            .call(wrap, margin.left - 20);

        // Y-axis click
        svg.selectAll(".y-label")
            .on("click", function(event, d) {
                showMiniProfile(sages.find(sage => sage.person === d), event);
            });
    }

    // Underline paths
    svg.selectAll(".clickable").each(function() {
        const textBox = this.getBBox();
        d3.select(this.parentNode)
            .append("line")
            .attr("class", "text-underline")
            .attr("x1", textBox.x)
            .attr("y1", textBox.y + textBox.height + 2)
            .attr("x2", textBox.x)
            .attr("y2", textBox.y + textBox.height + 2)
            .attr("class", "y-underline");
    });

    svg.selectAll(".clickable")
        .on("mouseenter", function() {
            const textBox = this.getBBox();
            d3.select(this.parentNode).select(".text-underline")
                .transition()
                .duration(300)
                .attr("x2", textBox.x + textBox.width);
        })
        .on("mouseleave", function() {
            const textBox = this.getBBox();
            d3.select(this.parentNode).select(".text-underline")
                .transition()
                .duration(300)
                .attr("x2", textBox.x);
        });

    // Bars (clipped to the zoomed years)
    const bars = svg.append("g")
        .attr("clip-path", "url(#plot-clip)")
        .selectAll(".bar")
        .data(sortedSages)
        .enter()
        .append("rect")
        .attr("class", "bar popup-button")
        .attr("x", d => x(Math.max(d.birth, from)))
        .attr("width", d => Math.max(2, x(Math.min(d.passing, to)) - x(Math.max(d.birth, from))))
        .attr("y", d => y(d.person) + (phone ? 21 : 0))
        .attr("height", phone ? 14 : y.bandwidth())
        .attr("data-message", d => `<strong>${d.person}</strong>: ${d.birth} - ${d.passing}`)
        .style("fill", d => getColor(d.background))
        .style("cursor", "pointer");
    if (!phone) bars
        .on("mouseover", function(event, d) { showPopup(d, event); })
        .on("mousemove", function(event, d) { showPopup(d, event); })
        .on("mouseout", () => { if (!pinnedSage) hidePopup(); })
        .on("click", function(event, d) { showMiniProfile(d, event); });

    // The "who was alive" line across the whole chart
    svg.append("line")
        .attr("class", "alive-line")
        .attr("y1", -margin.top)
        .attr("y2", height);

    // On phones the whole row is the tap target (a thin bar is hard to hit)
    if (phone) {
        svg.append("g")
            .selectAll("rect")
            .data(sortedSages)
            .enter()
            .append("rect")
            .attr("class", "row-hit")
            .attr("x", -margin.left)
            .attr("y", d => y(d.person))
            .attr("width", width + margin.left + margin.right)
            .attr("height", rowHeight)
            .attr("tabindex", 0)
            .attr("role", "button")
            .attr("aria-label", d => `${d.person}, ${d.birth} to ${d.passing}`)
            .on("click", (event, d) => showCard(d))
            .on("keydown", (event, d) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); showCard(d); } });
    } else {
        hideCard();
    }

    // X-axis, with a strip of era names above it
    const xAxisSvg = d3.select("#x-axis-svg").attr("height", 70);
    const strip = xAxisSvg.append("g").attr("class", "era-strip").attr("transform", `translate(${margin.left},2)`);
    const visibleEras = ERAS.filter(e => e.to > lo && e.from < to);
    const eraGroups = strip.selectAll("g").data(visibleEras).enter().append("g")
        .attr("class", d => `era-label era-${ERAS.indexOf(d)}`)
        // Tap, click or Enter shows the note as visible text (a hover tooltip never shows on a projector or iPad)
        .attr("tabindex", 0)
        .attr("role", "button")
        .attr("aria-label", d => `About the ${d.name} era`)
        .on("click", (event, d) => { event.stopPropagation(); showEraNote(d); })
        .on("keydown", (event, d) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); showEraNote(d); } });
    eraGroups.append("title").text(d => `About the ${d.name} era (click for details)`);
    eraGroups.append("rect")
        .attr("x", d => x(Math.max(d.from, lo)))
        .attr("width", d => Math.max(0, x(Math.min(d.to, to)) - x(Math.max(d.from, lo))))
        .attr("y", 0)
        .attr("height", 22)
        .attr("rx", 6);
    eraGroups.append("text")
        .attr("x", d => (x(Math.max(d.from, lo)) + x(Math.min(d.to, to))) / 2)
        .attr("y", 15)
        .attr("text-anchor", "middle")
        .text(d => d.name + ' (approx.) ⓘ');
    // Shorten a name that doesn't fit inside its band
    eraGroups.each(function() {
        const g = d3.select(this);
        const room = +g.select("rect").attr("width");
        const text = g.select("text");
        if (text.node().getComputedTextLength() > room - 8) text.text(text.datum().name + ' ⓘ');
        if (text.node().getComputedTextLength() > room - 8) text.text('ⓘ');
        if (text.node().getComputedTextLength() > room - 4) text.text('');
    });

    const axisG = xAxisSvg.append("g").attr("transform", `translate(${margin.left},30)`);
    axisG.call(d3.axisBottom(x).tickFormat(d3.format("d")).ticks(Math.max(4, Math.round(width / 90))))
        .selectAll("text")
        .attr("class", "timeline-label");
    axisG.append("line").attr("class", "alive-line").attr("y1", -5).attr("y2", 6);   // stops below the era names

    updateAlive();
}

// ===================== PHONE CARD =====================
function showCard(d) {
    const card = document.getElementById('sage-card');
    if (!card) return;
    cardSage = d;
    card.style.setProperty('--card-color', getColor(d.background));
    const body = document.getElementById('sage-card-body');
    body.innerHTML = miniProfileHtml(d);
    card.setAttribute('aria-label', d.person);
    card.hidden = false;
    miniReady.then(() => {
        if (cardSage === d && !card.hidden) body.innerHTML = miniProfileHtml(d);
    });
}
function hideCard() {
    const card = document.getElementById('sage-card');
    if (card) card.hidden = true;
}

// ===================== ERA NOTES =====================
function showEraNote(era) {
    const box = document.getElementById('era-note');
    if (!box) return;
    document.getElementById('era-note-text').innerHTML = era.note;
    box.hidden = false;
}
function hideEraNote() {
    const box = document.getElementById('era-note');
    if (box) box.hidden = true;
}

// ===================== "WHO WAS ALIVE IN …?" =====================
function updateAlive() {
    const out = document.getElementById('alive-result');
    const yearLabel = document.getElementById('alive-year');
    const clearBtn = document.getElementById('alive-clear');
    const on = aliveYear !== null && lastX;

    d3.selectAll('.alive-line')
        .style('display', on ? null : 'none')
        .attr('x1', on ? lastX(aliveYear) : 0)
        .attr('x2', on ? lastX(aliveYear) : 0);
    d3.selectAll('.bar').classed('dim', d => on && !isAlive(d, aliveYear));
    const byPerson = new Map(sages.map(s => [s.person, s]));
    d3.selectAll('.y-label').classed('dim', name => on && !isAlive(byPerson.get(name) || {}, aliveYear));

    if (!out) return;
    if (clearBtn) clearBtn.hidden = !on;
    if (!on) {
        yearLabel.textContent = '…';
        // On phones the instruction goes away once the slider has been used, to give the timeline room
        out.textContent = isPhone() && sliderUsed() ? '' : 'Move the slider to pick a year and see which sages were alive then.';
        return;
    }

    yearLabel.textContent = aliveYear;
    const alive = sortChronological(getFilteredSages().filter(d => isAlive(d, aliveYear)));
    const filtered = selectedBackgrounds.length > 0 ? ` (from the backgrounds you picked)` : '';
    out.innerHTML = '';
    const intro = document.createElement('span');
    intro.className = 'alive-intro';
    intro.textContent = alive.length === 0
        ? `In ${aliveYear}, none of the sages on this timeline${filtered} were alive.`
        : `In ${aliveYear}, ${alive.length} ${alive.length === 1 ? 'sage was' : 'sages were'} alive${filtered}:`;
    out.appendChild(intro);
    alive.forEach(d => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'alive-chip';
        b.style.setProperty('--chip-color', getColor(d.background));
        // Show each sage's age that year right on the button (it was hover-only, and it's the fun part)
        const age = aliveYear - d.birth;
        b.textContent = `${d.person} · ${age === 0 ? 'born' : `age ${age}`}`;
        b.title = `${d.person}: ${d.birth}–${d.passing}. About ${age} in ${aliveYear}.`;
        b.addEventListener('click', () => scrollToPerson(d.person));
        out.appendChild(b);
    });
}

function sliderUsed() {
    try { return localStorage.getItem('era-slider-used') === '1'; } catch { return false; }
}

function setAliveYear(year) {
    if (year !== null) { try { localStorage.setItem('era-slider-used', '1'); } catch { /* storage blocked */ } }
    aliveYear = year === null ? null : Math.min(Math.max(Math.round(year), zoomRange[0]), zoomRange[1]);
    const slider = document.getElementById('alive-slider');
    if (slider && aliveYear !== null) slider.value = aliveYear;
    updateAlive();
    if (aliveYear !== null) scrollToFirstAlive();
}

// In time order, the sages alive in the chosen year sit together: bring the first of them into view
function scrollToFirstAlive() {
    const container = document.getElementById('timeline-container');
    if (!container || !lastYScale || currentSort !== 'chronological') return;
    const first = lastSortedSages.find(d => isAlive(d, aliveYear));
    if (!first) return;
    container.scrollTop = Math.max(0, lastYScale(first.person) + lastMarginTop - 30);
}

function markZoomButton(range) {
    document.querySelectorAll('#zoom-container .zoom-button').forEach(b => {
        const active = b.dataset.from == range[0] && b.dataset.to == range[1];
        b.classList.toggle('filter-clicked', active);
        b.setAttribute('aria-pressed', String(active));
    });
}

function setZoom(range) {
    zoomRange = range;
    markZoomButton(range);
    const slider = document.getElementById('alive-slider');
    if (slider) {
        slider.min = range[0];
        slider.max = range[1];
        if (aliveYear === null) slider.value = Math.round((range[0] + range[1]) / 2);
    }
    // If the chosen year isn't in the new period, turn the slider off instead of silently moving the
    // year to the edge (that left almost every bar faded and looked broken)
    if (aliveYear !== null && (aliveYear < range[0] || aliveYear > range[1])) {
        aliveYear = null;
        if (slider) slider.value = Math.round((range[0] + range[1]) / 2);
    }
    renderChart();
    const container = document.getElementById('timeline-container');
    if (container) container.scrollTop = 0;
    if (aliveYear !== null) scrollToFirstAlive();
}

function scrollToPerson(personName) {
  const container = document.getElementById('timeline-container');
  if (!container || !lastYScale) return;

  // Not on the chart right now (hidden by a background filter or outside the zoom)? Show everything first.
  if (lastYScale(personName) == null) {
    const sage = sages.find(s => s.person === personName);
    if (!sage) return;
    if (selectedBackgrounds.length && !selectedBackgrounds.includes(sage.background)) {
      selectedBackgrounds.length = 0;
      d3.selectAll('.filter-item').classed('active', false).classed('filter-clicked', false);
    }
    if (sage.passing < zoomRange[0] || sage.birth > zoomRange[1]) setZoom(FULL_RANGE);
    else renderChart();
  }

  const yPos = lastYScale(personName);
  if (yPos == null) return;

  // Center the row in the scroll window
  const targetTop = Math.max(0, yPos + lastMarginTop - container.clientHeight / 2);

  container.scrollTo({
    top: targetTop,
    behavior: 'smooth'
  });

  // Brief highlight on the bar + label
  d3.selectAll('.bar')
    .classed('flash', d => d.person === personName);

  d3.selectAll('.y-label')
    .classed('flash', d => d === personName);

  setTimeout(() => {
    d3.selectAll('.bar').classed('flash', false);
    d3.selectAll('.y-label').classed('flash', false);
  }, 2500);
}

// ===================== TEXT WRAP =====================
function wrap(text, width) {
    text.each(function() {
        let textEl = d3.select(this),
            words = textEl.text().split(/\s+/).reverse(),
            word,
            line = [],
            lineNumber = 0,
            lineHeight = 1.1,
            y = textEl.attr("y"),
            dy = parseFloat(textEl.attr("dy")),
            tspan = textEl.text(null).append("tspan").attr("x", -10).attr("y", y).attr("dy", dy + "em");

        while (word = words.pop()) {
            line.push(word);
            tspan.text(line.join(" "));
            if (tspan.node().getComputedTextLength() > width) {
                line.pop();
                tspan.text(line.join(" "));
                line = [word];
                tspan = textEl.append("tspan").attr("x", -10).attr("y", y).attr("dy", ++lineNumber * lineHeight + dy + "em").text(word);
            }
        }
    });
}

function startTour() {
    const intro = introJs();

    intro.setOptions({
        showProgress: true,
        showBullets: false,
        exitOnOverlayClick: false,
        exitOnEsc: true,
        disableInteraction: true,
        scrollToElement: false,
        steps: [
            {
                // No element: intro.js then centres the welcome card. Pointing it at 'body' put the card
                // above the top of the screen, where it couldn't be seen.
                intro: `
                <h3>👋 Welcome</h3>
                This page shows a timeline of sages.
                Let’s take a quick tour.
                `
            },
            {
                element: '#timeline-container',
                intro: `
                <h3>🕰️ Timeline</h3>
                This timeline shows the relative lifetimes of sages. ${isPhone() ? 'Tap a sage to see a mini profile, then Open profile to read more. Phones open on 1200–1500; tap All years to see everyone.' : "Hover over a bar to see a sage's dates. Click a bar or a name for a mini profile, with a link to the full profile."}
                `
            },
            {
                element: '#background-container',
                intro: `
                <h3>🏷️ Background</h3>
                The color of the bar indicates the background of that sage. Click a background to filter for sages with that background.
                `
            },
            {
                element: '#sorting-container',
                intro: `
                <h3>⇅ Sort</h3>
                You can sort in time order or in alphabetical order by clicking one of these buttons.
                `
            },
            {
                element: '#search-container',
                intro: `
                <h3>🔍 Search</h3>
                Type a name into the search box to find a specific sage. Click on a name in the search results to jump to that sage on the timeline. Not sure of the spelling? It will suggest the closest names.
                `
            },
            {
                element: '#zoom-container',
                intro: `
                <h3>🔎 Zoom</h3>
                Pick a period to zoom in. Only the sages alive in those years are shown, so the bars are bigger and easier to compare.
                `
            },
            {
                element: '.alive-tool',
                intro: `
                <h3>⏳ Who was alive?</h3>
                Drag the slider to a year. Everyone who was alive then lights up, and their names and ages appear underneath. Click a name to jump to that sage.
                `
            },
            {
                element: '#x-axis-container',
                intro: `
                <h3>📜 Eras</h3>
                The shaded bands show the Geonim, Rishonim and Acharonim. Click an era's name to learn about it. The dividing years are approximate, and scholars draw them differently.
                `
            },
            {
                element: '#info-button',
                intro: `
                <h3>🚶 Tour</h3>
                Click here to see this tour again.
                `
            }
        ]
    });

    intro.start();
}


// ===================== DOMContentLoaded =====================
document.addEventListener('DOMContentLoaded', () => {
    // Assign popup elements
    popup = document.getElementById('popup');
    popupMessage = document.querySelector('.popup-message');

    // Initialize sages
    initializeSages();

    // Sort buttons
    const chronologicalButton = document.getElementById("sort-chronological");
    const alphabeticalButton = document.getElementById("sort-alphabetical");

    chronologicalButton.classList.add('filter-clicked');

    chronologicalButton.addEventListener('click', () => {
        alphabeticalButton.classList.remove('filter-clicked');
        chronologicalButton.classList.add('filter-clicked');
        sortData('chronological');
    });

    alphabeticalButton.addEventListener('click', () => {
        chronologicalButton.classList.remove('filter-clicked');
        alphabeticalButton.classList.add('filter-clicked');
        sortData('alphabetical');
    });

    // Background filter buttons
    const filterItems = document.querySelectorAll('.filter-item.chart-button-item');
    filterItems.forEach(item => {
        if (!item.id.includes('sort')) {
            const background = item.getAttribute('data-background');
            item.style.backgroundColor = getColor(background);
            item.addEventListener('click', () => filterByBackground(background));
        }
    });

    // Zoom buttons
    const zoomBox = document.getElementById('zoom-container');
    ZOOMS.forEach(z => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chart-button-item zoom-button';
        b.dataset.from = z.range[0];
        b.dataset.to = z.range[1];
        b.textContent = z.label;
        b.addEventListener('click', () => setZoom(z.range));
        zoomBox.appendChild(b);
    });
    markZoomButton(zoomRange);

    // "Who was alive in …?" slider
    const slider = document.getElementById('alive-slider');
    slider.min = zoomRange[0];
    slider.max = zoomRange[1];
    slider.value = zoomRange === FULL_RANGE ? 1200 : Math.round((zoomRange[0] + zoomRange[1]) / 2);
    slider.addEventListener('input', () => setAliveYear(Number(slider.value)));
    document.getElementById('alive-clear').addEventListener('click', () => setAliveYear(null));

    // A tap anywhere else closes a sage's details (the tap-to-see popup on touch screens),
    // the search suggestions, and an open era note
    const closeSearch = () => {
        const list = document.getElementById('search-results');
        list.innerHTML = '';
        list.style.padding = '0';
    };
    document.addEventListener('click', e => {
        if (!e.target.closest('.bar, .y-label, #popup')) hidePopup();
        if (!e.target.closest('.row-hit, #sage-card')) hideCard();
        if (!e.target.closest('#search-container')) closeSearch();
        if (!e.target.closest('#era-note, .era-label')) hideEraNote();
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') { closeSearch(); hideEraNote(); hidePopup(); hideCard(); }
    });
    document.getElementById('era-note-close').addEventListener('click', hideEraNote);
    document.getElementById('sage-card-close').addEventListener('click', hideCard);
    // Scrolling moves the bars away from an open mini profile, so close it
    document.getElementById('timeline-container').addEventListener('scroll', hidePopup);

    // Resize listener
    window.addEventListener('resize', renderChart);
});
