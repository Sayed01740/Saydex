// Applies the saved theme before first paint so light mode does not flash dark.
// A file of its own, because the site's security policy allows no scripts written inside the page.
(function () {
  try {
    var t = localStorage.getItem('saydex_theme') || localStorage.getItem('axiom_theme');
    if (t === 'light') {
      var r = document.documentElement;
      r.classList.remove('dark');
      r.classList.add('light');
      r.setAttribute('data-theme', 'light');
      document.querySelector('meta[name="theme-color"]').content = '#F9F9FA';
    }
  } catch (e) {}
})();
