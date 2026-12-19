// Local stand-in for the Claude Design artifact runtime (dc-runtime.js), part of foliagelabs/canvas. Supports: <x-dc>, <helmet>,
// <script type="text/x-dc"> with `class Component extends DCLogic { renderVals() }`, <sc-for list as>,
// <sc-if value>, {{path}} in text and attributes. Everything else is ignored.
(function () {
  class DCLogic { constructor(props) { this.props = props || {}; } renderVals() { return {}; } }
  window.DCLogic = DCLogic;
  const framed = window.parent !== window;

  function ev(expr, scope) {
    expr = expr.trim();
    let neg = false;
    while (expr[0] === '!') { neg = !neg; expr = expr.slice(1).trim(); }
    let v;
    if (expr === 'true') v = true; else if (expr === 'false') v = false;
    else if (expr === 'null' || expr === 'undefined') v = undefined;
    else if (/^-?\d+(\.\d+)?$/.test(expr)) v = Number(expr);
    else if (/^(['"]).*\1$/.test(expr)) v = expr.slice(1, -1);
    else { v = scope; for (const k of expr.split('.')) { if (v == null) { v = undefined; break; } v = v[k]; } }
    return neg ? !v : v;
  }
  const whole = /^\s*\{\{([^{}]*)\}\}\s*$/;
  function interp(s, scope) {
    if (s.indexOf('{{') < 0) return s;
    return s.replace(/\{\{([^{}]*)\}\}/g, (_, e) => { const v = ev(e, scope); return v == null || v === false ? '' : String(v); });
  }
  function render(node, scope, out) {
    if (node.nodeType === 3) { out.push(document.createTextNode(interp(node.nodeValue, scope))); return; }
    if (node.nodeType !== 1) { return; }
    const tag = node.tagName.toLowerCase();
    if (tag === 'sc-for') {
      const m = whole.exec(node.getAttribute('list') || ''); const list = m ? ev(m[1], scope) : [];
      const as = node.getAttribute('as') || 'item';
      (Array.isArray(list) ? list : []).forEach((item, index) => {
        const s = Object.create(scope); s[as] = item; s.index = index;
        for (const c of node.childNodes) render(c, s, out);
      });
      return;
    }
    if (tag === 'sc-if') {
      const m = whole.exec(node.getAttribute('value') || ''); const v = m ? ev(m[1], scope) : node.getAttribute('value');
      if (v && v !== 'false') for (const c of node.childNodes) render(c, scope, out);
      return;
    }
    const el = document.createElementNS(node.namespaceURI, node.localName);
    const clone = node.cloneNode(false);
    for (const a of clone.attributes) {
      if (a.name.startsWith('hint-')) continue;
      try { el.setAttribute(a.name, interp(a.value, scope)); } catch (e) {}
    }
    if (framed && tag === 'a' && /\.dc\.html/.test(el.getAttribute('href') || '')) el.setAttribute('target', '_blank');
    for (const c of node.childNodes) { const kids = []; render(c, scope, kids); kids.forEach(k => el.appendChild(k)); }
    out.push(el);
  }

  function boot() {
    const root = document.querySelector('x-dc');
    if (!root) return;
    const helmet = root.querySelector('helmet');
    if (helmet) { while (helmet.firstChild) document.head.appendChild(helmet.firstChild); helmet.remove(); }
    let vals = {};
    const sc = document.querySelector('script[data-dc-script]');
    if (sc) {
      try {
        let props = {}; try { props = JSON.parse(sc.getAttribute('data-props') || '{}'); } catch (e) {}
        const Comp = new Function('DCLogic', sc.textContent + '\n;return Component;')(DCLogic);
        vals = new Comp(props).renderVals() || {};
      } catch (e) { console.error('dc script failed', e); }
    }
    const out = [];
    for (const c of Array.from(root.childNodes)) render(c, vals, out);
    out.forEach(n => root.parentNode.insertBefore(n, root));
    root.remove();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
