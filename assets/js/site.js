// Shared behaviour for every page: navigation, scroll reveals, CV switcher.

(() => {
  const body = document.body;

  // ---- Mobile navigation ----
  const toggle = document.querySelector('.nav-toggle');
  if (toggle) {
    const setOpen = (open) => {
      body.classList.toggle('nav-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    };
    toggle.addEventListener('click', () => setOpen(!body.classList.contains('nav-open')));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
    window.matchMedia('(min-width: 834px)').addEventListener('change', (e) => { if (e.matches) setOpen(false); });
  }

  // ---- Overlay nav turns solid once the page scrolls ----
  const overlayNav = document.querySelector('.global-nav.is-overlay');
  if (overlayNav) {
    const onScroll = () => overlayNav.classList.toggle('is-scrolled', window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // ---- Reveal on scroll (staggered within a group) ----
  const reveals = document.querySelectorAll('.reveal');
  if (reveals.length && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        const siblings = el.parentElement ? Array.from(el.parentElement.querySelectorAll(':scope > .reveal')) : [];
        el.style.transitionDelay = `${Math.max(0, siblings.indexOf(el)) * 70}ms`;
        el.classList.add('is-visible');
        io.unobserve(el);
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('is-visible'));
  }

  // ---- CV: segmented control flips the card; the card opens the matching PDF ----
  const flip = document.querySelector('[data-cv-flip]');
  if (flip) {
    const buttons = document.querySelectorAll('[data-cv-lang]');
    const download = document.querySelector('[data-cv-download]');
    const files = {
      en: { href: 'assets/pdf/ResumeAMANN.pdf', name: 'Guillaume_Amann_CV_EN.pdf', label: 'English résumé' },
      fr: { href: 'assets/pdf/cvAMANN.pdf', name: 'Guillaume_Amann_CV_FR.pdf', label: 'CV en français' },
    };
    const select = (lang) => {
      flip.classList.toggle('is-flipped', lang === 'fr');
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cvLang === lang)));
      flip.href = files[lang].href;
      flip.setAttribute('aria-label', `Open ${files[lang].label} (PDF)`);
      if (download) {
        download.href = files[lang].href;
        download.setAttribute('download', files[lang].name);
      }
    };
    buttons.forEach((b) => b.addEventListener('click', () => select(b.dataset.cvLang)));
    select('en');
  }

  // ---- Footer year ----
  document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
})();
