/* Tiny runtime for the interactive pages: renders a template ({{ holes }}, sc-for, sc-if)
   from a Component's state, patches the DOM in place, and saves state on this device only. */
(function () {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const lookup = (path, scope) => {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), scope);
  };
  const HOLE = '\\{\\{\\s*([^}]+?)\\s*\\}\\}';

  function interpolate(str, scope, handlers) {
    str = str.replace(new RegExp('(\\s)([\\w:-]+)="' + HOLE + '"', 'g'), (all, sp, name, expr) => {
      const v = lookup(expr, scope);
      const n = name.toLowerCase();
      if (typeof v === 'function') {
        handlers.push(v);
        return sp + 'data-h-' + n.replace(/^on/, '') + '="' + (handlers.length - 1) + '"';
      }
      if (n === 'checked') return v ? sp + 'checked' : '';
      if (typeof v === 'boolean') return sp + name + '="' + v + '"';
      return sp + name + '="' + esc(v == null ? '' : v) + '"';
    });
    return str.replace(new RegExp(HOLE, 'g'), (all, expr) => {
      const v = lookup(expr, scope);
      return esc(v == null ? '' : v);
    });
  }

  function expand(str, scope, handlers) {
    const open = /<sc-(for|if)\b([^>]*)>/g;
    let out = '', pos = 0, m;
    while ((m = open.exec(str))) {
      out += interpolate(str.slice(pos, m.index), scope, handlers);
      const tag = /<(\/?)sc-(for|if)\b[^>]*>/g;
      tag.lastIndex = open.lastIndex;
      let depth = 1, t, end = -1;
      while ((t = tag.exec(str))) {
        depth += t[1] ? -1 : 1;
        if (!depth) { end = t.index; break; }
      }
      const inner = str.slice(open.lastIndex, end);
      const attrs = m[2];
      if (m[1] === 'for') {
        const list = lookup(attrs.match(new RegExp('list="' + HOLE + '"'))[1], scope) || [];
        const as = attrs.match(/as="(\w+)"/)[1];
        list.forEach((item) => { out += expand(inner, Object.assign({}, scope, { [as]: item }), handlers); });
      } else if (lookup(attrs.match(new RegExp('\\svalue="' + HOLE + '"'))[1], scope)) {
        out += expand(inner, scope, handlers);
      }
      pos = tag.lastIndex;
      open.lastIndex = pos;
    }
    return out + interpolate(str.slice(pos), scope, handlers);
  }

  function syncAttrs(a, b) {
    [...a.attributes].forEach((at) => { if (!b.hasAttribute(at.name)) a.removeAttribute(at.name); });
    [...b.attributes].forEach((at) => { if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value); });
    if (a.nodeName === 'INPUT') {
      if (a.type === 'checkbox') a.checked = b.hasAttribute('checked');
      else if (b.hasAttribute('value') && a.value !== b.getAttribute('value')) a.value = b.getAttribute('value');
    }
  }
  function morph(a, b) {
    const oc = [...a.childNodes], nc = [...b.childNodes];
    nc.forEach((n, i) => {
      const o = oc[i];
      if (!o) a.appendChild(n);
      else if (o.nodeType === n.nodeType && o.nodeName === n.nodeName) {
        if (n.nodeType === 3) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; }
        else if (n.nodeType === 1) { syncAttrs(o, n); if (o.nodeName !== 'TEXTAREA') morph(o, n); }
      } else a.replaceChild(n, o);
    });
    oc.slice(nc.length).forEach((o) => a.removeChild(o));
  }

  class DCLogic {
    constructor(p) { this.props = p || {}; this.state = {}; }
    setState(o) { Object.assign(this.state, o); this._changed(); }
    renderVals() { return {}; }
    clearFields() { this._rt.clearFields(); }
  }

  function mount(Comp, opts) {
    const root = document.getElementById('app');
    const tpl = document.getElementById('dc-tpl').textContent;
    const key = 'roadbook:' + opts.page;
    const comp = new Comp({});
    const saved = store.get(key + ':state');
    if (saved) Object.assign(comp.state, saved, { confirm: false });
    let handlers = [];
    const sig = (ta, i) => { const p = ta.previousElementSibling; return (p && p.tagName === 'LABEL' ? p.textContent : ta.getAttribute('placeholder') || '') + '#' + i; };
    const restore = () => {
      const f = store.get(key + ':fields') || {};
      root.querySelectorAll('textarea').forEach((ta, i) => {
        if (!ta._r) { ta._r = true; const v = f[sig(ta, i)]; if (v) ta.value = v; }
      });
    };
    const render = () => {
      handlers = [];
      const html = expand(tpl, comp.renderVals(), handlers);
      const next = document.createElement('div');
      next.innerHTML = html;
      morph(root, next);
      restore();
    };
    comp._rt = {
      clearFields() { store.del(key + ':fields'); root.querySelectorAll('textarea').forEach((t) => { t.value = ''; }); }
    };
    comp._changed = () => { store.set(key + ':state', comp.state); render(); };
    ['click', 'change', 'input'].forEach((ev) => {
      root.addEventListener(ev, (e) => {
        const el = e.target.closest('[data-h-' + ev + ']');
        if (el && root.contains(el)) { const h = handlers[+el.getAttribute('data-h-' + ev)]; if (h) h(e); }
        if (ev === 'input' && e.target.tagName === 'TEXTAREA') {
          const f = store.get(key + ':fields') || {};
          const tas = [...root.querySelectorAll('textarea')];
          f[sig(e.target, tas.indexOf(e.target))] = e.target.value;
          store.set(key + ':fields', f);
        }
      });
    });
    render();
  }
  window.DCLogic = DCLogic;
  window.DC = { mount };
})();
