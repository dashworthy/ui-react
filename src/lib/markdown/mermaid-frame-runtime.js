/*
 * Runs inside the diagram frame (mermaid-frame.ts), after mermaid's own
 * script, which sets the global `mermaid`. For each job the page that made
 * the frame sends, it lays one diagram out with mermaid and sends back
 * mermaid's SVG, or its error. It answers that page alone, and only its
 * messages: one from anywhere else is ignored. The page reads it as text and
 * puts it in the frame's srcdoc, so it is plain script, never a module.
 */
(function () {
    'use strict';

    var page = parent;
    var origin = document.currentScript.getAttribute('data-origin') || '*';

    function send(message) {
        page.postMessage(message, origin);
    }

    /** An error's text: an Error's message, a mermaid parse error's `str`, or anything else thrown, as a string. */
    function text(error) {
        if (error && typeof error.message === 'string') {
            return error.message;
        }

        return error && typeof error.str === 'string' ? error.str : String(error);
    }

    if (typeof mermaid === 'undefined' || typeof mermaid.render !== 'function') {
        send({ kind: 'dui-mermaid-ready', error: 'Mermaid did not start in the diagram frame.' });

        return;
    }

    addEventListener('message', function (event) {
        var job = event.data;

        if (event.source !== page || !job || job.kind !== 'dui-mermaid-job' || typeof job.id !== 'string' || typeof job.source !== 'string') {
            return;
        }

        // What mermaid leaves in the body, such as the #cy of a mindmap that failed, goes before the next job.
        var before = Array.prototype.slice.call(document.body.children);
        var scratch = document.createElement('div');

        scratch.style.width = (job.width > 0 ? job.width : 800) + 'px';
        document.body.appendChild(scratch);

        Promise.resolve()
            .then(function () {
                mermaid.initialize(job.config);

                return mermaid.render(job.id, job.source, scratch);
            })
            .then(
                function (result) {
                    send({ kind: 'dui-mermaid-result', id: job.id, svg: String(result.svg) });
                },
                function (error) {
                    send({ kind: 'dui-mermaid-result', id: job.id, error: text(error) });
                }
            )
            .then(function () {
                Array.prototype.slice.call(document.body.children).forEach(function (element) {
                    if (before.indexOf(element) === -1) {
                        element.remove();
                    }
                });
            });
    });

    send({ kind: 'dui-mermaid-ready' });
})();
