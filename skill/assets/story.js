/* Local explorations beside the complete source lesson. Never edit answers or progress. */
window.DTHStory = (() => {
  'use strict';
  const mounted = new WeakSet();
  const number = i => String(i + 1).padStart(2, '0');

  function render(data, esc, math) {
    const steps = data.kind === 'steps';
    const rows = steps ? data.steps : data.nodes;
    const heading = '<div class="story-heading"><strong>' + esc(data.title) +
      '</strong><button type="button" class="story-all" aria-expanded="true" hidden></button></div>';
    if (steps) {
      const cards = rows.map((row, i) =>
        '<li class="story-step"><span class="story-number" aria-hidden="true">' + number(i) +
        '</span><div class="story-explanation"><strong>' + esc(row.title) +
        '</strong><div class="story-text">' + esc(row.text) + '</div>' +
        (row.tex ? '<div class="story-equation" tabindex="0" role="region" aria-label="第 ' +
         (i + 1) + ' 步公式">' + math(row.tex, true) + '</div>' : '') +
        '<div class="story-why"><b>依据</b>' + esc(row.why) + '</div></div></li>'
      ).join('');
      return '<div class="story story-steps">' + heading +
        '<ol class="story-path" role="list">' + cards + '</ol>' +
        '<div class="story-controls" hidden><span class="story-position" role="status"></span>' +
        '<button type="button" class="story-prev">上一步</button>' +
        '<button type="button" class="story-next">下一步</button></div></div>';
    }
    const nodes = rows.map((node, i) =>
      (i ? '<div class="story-link"><span>' + esc(data.links[i-1]) + '</span>' +
       '<i aria-hidden="true"></i></div>' : '') +
      '<button type="button" class="story-node" aria-pressed="false"><span>' + number(i) +
      '</span>' + esc(node.title) + '</button>'
    ).join('');
    const details = rows.map((node, i) =>
      '<div class="story-detail"><strong>' + number(i) + ' · ' + esc(node.title) +
      '</strong><div class="story-text">' + esc(node.text) + '</div></div>'
    ).join('');
    return '<div class="story story-chain">' + heading +
      '<div class="story-trail' + (rows.length > 4 ? ' story-long' : '') +
      '" role="group" aria-label="选择节点查看解释">' + nodes + '</div>' +
      '<div class="story-notes" aria-live="polite">' + details + '</div></div>';
  }

  function activate(box) {
    if (mounted.has(box)) return;
    mounted.add(box);
    let current = 0, all = false;
    const steps = box.classList.contains('story-steps');
    const panels = Array.from(box.querySelectorAll(steps ? '.story-step' : '.story-detail'));
    const nodes = box.querySelectorAll('.story-node');
    const toggle = box.querySelector('.story-all');
    const controls = box.querySelector('.story-controls');
    const prev = box.querySelector('.story-prev'), next = box.querySelector('.story-next');
    function show() {
      toggle.hidden = false;
      toggle.textContent = steps ? (all ? '回到分步' : '看完整思路') : (all ? '逐个查看' : '全部解释');
      toggle.setAttribute('aria-expanded', String(all));
      panels.forEach((panel, i) => {
        panel.hidden = !all && (steps ? i > current : i !== current);
        panel.classList.toggle('story-current', !all && i === current);
      });
      if (steps) {
        controls.hidden = all;
        prev.disabled = current === 0;
        next.disabled = current === panels.length - 1;
        box.querySelector('.story-position').textContent = '第 ' + (current + 1) + ' / ' + panels.length + ' 步';
      } else {
        nodes.forEach((node, i) => node.setAttribute('aria-pressed', String(!all && i === current)));
      }
    }
    function select(i) {
      if (i < 0 || i >= panels.length) return;
      current = i;
      all = false;
      show();
      const panel = panels[i];
      const rect = panel.getBoundingClientRect();
      if (rect.bottom > window.innerHeight || rect.top < 0) panel.scrollIntoView({block:'nearest'});
    }
    toggle.onclick = () => { all = !all; show(); };
    if (steps) {
      prev.onclick = () => select(current - 1);
      next.onclick = () => select(current + 1);
    } else {
      nodes.forEach((node, i) => { node.onclick = () => select(i); });
    }
    show();
  }

  function mount(root) {
    if (root.matches?.('.story')) activate(root);
    root.querySelectorAll('.story').forEach(activate);
  }
  return {render, mount};
})();
