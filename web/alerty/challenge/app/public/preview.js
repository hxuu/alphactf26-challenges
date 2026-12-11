(function () {
  var form = document.getElementById('alert-form');
  var sevEl = document.getElementById('pv-sev');
  var bodyEl = document.getElementById('pv-body');
  if (!form || !sevEl || !bodyEl) return;
  function render() {
    var sev = form.querySelector('input[name=severity]:checked');
    var v = sev ? sev.value : 'INFO';
    var title = form.elements.title.value || form.elements.title.placeholder;
    var message = form.elements.message.value || form.elements.message.placeholder;
    sevEl.textContent = '[' + v + ']';
    sevEl.className = 'sev sev--' + v.toLowerCase();
    bodyEl.textContent = title + ': ' + message;
  }
  form.addEventListener('input', render);
  form.addEventListener('change', render);
  render();
})();
