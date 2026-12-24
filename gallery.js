(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const config = globalThis.STUDIO;
  function menu(open) {
    $('#nav').classList.toggle('open', open);
    $('.menu').setAttribute('aria-expanded', String(open));
  }
  $('.menu').onclick = () => menu(!$('#nav').classList.contains('open'));
  document.addEventListener('click', event => {
    if (!event.target.closest('.menu')) menu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('#nav').classList.contains('open')) {
      menu(false);
      $('.menu').focus();
    }
  });
  $('#no-pictures').hidden = config.photos.length > 0;
  if (config.photos.length) {
    $('#picture-total').textContent = config.photos.length + (config.photos.length === 1 ? ' снимка' : ' снимки');
    const viewer = $('#lightbox');
    viewer.querySelector('.close').onclick = () => viewer.close();
    viewer.onclick = e => { if (e.target === viewer) viewer.close(); };
    const fullPhoto = viewer.querySelector('img');
    const count = config.photos.length;
    let active = 0;
    function setPhoto(img, photo) {
      img.src = photo.src;
      img.alt = photo.alt;
      img.style.objectPosition = '50% ' + (photo.position || '50%');
    }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    function showPhoto(index) {
      active = (index + count) % count;
      const photo = config.photos[active];
      setPhoto(fullPhoto, photo);
      if (viewer.open && !reduced.matches) fullPhoto.animate([{ opacity: .4 }, { opacity: 1 }], { duration: 300 });
      $('#photo-count').textContent = (active + 1) + ' / ' + count;
      $('#photo-caption').textContent = photo.alt;
    }
    config.photos.forEach((photo, index) => {
      const button = document.createElement('button');
      const img = new Image();
      img.loading = 'lazy';
      setPhoto(img, photo);
      if (photo.zoom) button.style.setProperty('--zoom', photo.zoom);
      button.setAttribute('aria-haspopup', 'dialog');
      const caption = document.createElement('span');
      caption.textContent = photo.title || photo.alt;
      caption.setAttribute('aria-hidden', 'true');
      button.append(img, caption);
      button.onclick = () => {
        showPhoto(index);
        viewer.showModal();
      };
      $('.photos').append(button);
    });
    $('#photo-prev').hidden = $('#photo-next').hidden = count === 1;
    $('#photo-prev').onclick = () => showPhoto(active - 1);
    $('#photo-next').onclick = () => showPhoto(active + 1);
    const requested = /^#photo-(\d+)$/.exec(location.hash);
    if (requested && +requested[1] >= 1 && +requested[1] <= count) {
      showPhoto(Number(requested[1]) - 1);
      viewer.showModal();
      history.replaceState(null, '', location.pathname + location.search);
    }
    viewer.addEventListener('keydown', event => {
      if (event.key === 'ArrowLeft') showPhoto(active - 1);
      if (event.key === 'ArrowRight') showPhoto(active + 1);
    });
    let touch;
    fullPhoto.addEventListener('touchstart', event => {
      touch = event.touches.length === 1 ? event.touches[0] : null;
    }, { passive: true });
    fullPhoto.addEventListener('touchend', event => {
      if (!touch) return;
      const end = event.changedTouches[0];
      const dx = end.clientX - touch.clientX;
      const dy = end.clientY - touch.clientY;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) showPhoto(active + (dx < 0 ? 1 : -1));
      touch = null;
    });
  }

})();
