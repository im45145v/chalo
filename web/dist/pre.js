// CSP-safe bootstrap: starts the Explore request early and loads web fonts without blocking first paint.
(function () {
  try {
    var l = JSON.parse(localStorage.getItem('chalo_loc2') || '{}');
    document.documentElement.setAttribute('data-theme', localStorage.getItem('chalo_theme') || 'light');
    if (location.pathname === '/' && !l.lat && !l.near) {
      var c = l.city || 'blr'; var h = {}; var t = localStorage.getItem('chalo_token'); if (t) h.Authorization = 'Bearer ' + t;
      window.__pre = { city: c, p: fetch('/api/events?city=' + c, { headers: h }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }) };
    }
  } catch (e) {}
  var k = document.createElement('link'); k.rel = 'stylesheet';
  k.href = 'https://fonts.googleapis.com/css2?family=Baloo+2:wght@600;800&family=Noto+Sans:wght@400;600;800&display=swap';
  document.head.appendChild(k);
})();
