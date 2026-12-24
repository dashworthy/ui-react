/*
 * Runs inside the diagram frame (mermaid-frame.ts), after mermaid's own
 * script, which sets the global `mermaid`. It tells the page that made the
 * frame that it is ready, and takes one end of a channel from that page
 * alone, once. For each job that comes on the channel, it lays one diagram
 * out with mermaid and sends back mermaid's SVG, or its error, on the
 * channel. A message from anywhere else, a second channel, and a job by
 * message are ignored. The page reads it as text and puts it in the frame's
 * srcdoc, so it is plain script, never a module.
 */
(function () {
    'use strict';

    var page = parent;
    var origin = document.currentScript.getAttribute('data-origin') || '*';
    var port = null;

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

    function layOut(job) {
        if (!job || job.kind !== 'dui-mermaid-job' || typeof job.id !== 'string' || typeof job.source !== 'string') {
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
                    port.postMessage({ kind: 'dui-mermaid-result', id: job.id, svg: String(result.svg) });
                },
                function (error) {
                    port.postMessage({ kind: 'dui-mermaid-result', id: job.id, error: text(error) });
                }
            )
            .then(function () {
                Array.prototype.slice.call(document.body.children).forEach(function (element) {
                    if (before.indexOf(element) === -1) {
                        element.remove();
                    }
                });
            });
    }

    addEventListener('message', function (event) {
        var data = event.data;

        if (port !== null || event.source !== page || !data || data.kind !== 'dui-mermaid-port' || !data.port || typeof data.port.postMessage !== 'function') {
            return;
        }

        port = data.port;
        port.onmessage = function (message) {
            layOut(message.data);
        };
    });

    send({ kind: 'dui-mermaid-ready' });
})();
