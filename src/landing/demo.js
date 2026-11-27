(() => {
  const site = document.getElementById('site');
  const demo = document.getElementById('demo');
  const frame = document.getElementById('frame');
  const back = document.getElementById('back');
  let opener;

  for (const button of document.querySelectorAll('[data-demo]')) {
    button.addEventListener('click', () => {
      opener = button;
      if (!frame.hasAttribute('srcdoc')) {
        const encoded = JSON.parse(document.getElementById('demo-data').textContent);
        const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
        frame.srcdoc = new TextDecoder().decode(bytes);
      }
      site.hidden = true;
      demo.hidden = false;
      window.scrollTo(0, 0);
      back.focus();
    });
  }
  back.addEventListener('click', () => {
    demo.hidden = true;
    site.hidden = false;
    opener.focus();
  });
})();
