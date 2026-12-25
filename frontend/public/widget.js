/*
 * FE-JOB-25: the open positions of a company, on its own website.
 *   <script src="https://<smartrecruit>/widget.js" data-company="<slug>" async></script>
 * The list appears where the script is, or in the element whose CSS selector is given by data-target.
 */
(function () {
  var script = document.currentScript;
  if (!script || !script.dataset.company) return;
  var origin = new URL(script.src).origin;
  var frame = document.createElement('iframe');
  frame.src = origin + '/embed/' + encodeURIComponent(script.dataset.company);
  frame.title = script.dataset.title || 'Offres d’emploi';
  frame.loading = 'lazy';
  frame.style.cssText = 'display:block;width:100%;height:320px;border:0;color-scheme:light';
  window.addEventListener('message', function (event) {
    if (event.source !== frame.contentWindow || event.origin !== origin) return;
    if (event.data && event.data.type === 'smartrecruit:height') frame.style.height = Math.ceil(event.data.height) + 'px';
  });
  var target = script.dataset.target && document.querySelector(script.dataset.target);
  if (target) target.appendChild(frame);
  else script.parentNode.insertBefore(frame, script.nextSibling);
})();
