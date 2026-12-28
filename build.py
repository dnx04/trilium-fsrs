#!/usr/bin/env python3
"""Build trilium-fsrs.zip, a Trilium ZIP export (formatVersion 2) that can be imported directly.

Usage:  python3 build.py            -> verifies/fetches the pinned libraries, writes trilium-fsrs.zip next to this file
        python3 build.py --version  -> prints the package version
        python3 build.py --offline  -> uses src/ts-fsrs.js and src/dompurify.js caches (still verified)
Then in Trilium: right-click a note -> Import into note -> pick the zip, UNTICK "Safe import".
"""
import hashlib, html, json, re, sys, urllib.request, zipfile
from pathlib import Path

VERSION = "1.0.0-rc3"   # shown in the footer of the Review UI; release tags must be "v" + this

HERE = Path(__file__).parent
SRC = HERE / "src"

CDN = "https://cdn.jsdelivr.net/npm"
# Exact pinned dependencies. Never use floating version tags.
PACKAGES = {
    "ts-fsrs": {
        "version": "5.4.2",
        "path": "dist/index.umd.js",
        "sha256": "59b7444121d0aae5bb969097ed95df38eff4a4f878e459703c63720f6b6a176b",
    },
    "dompurify": {
        "version": "3.5.2",
        "path": "dist/purify.min.js",
        "sha256": "4393b00a2550753ce7ea2b54034f88d9a0759242af9d28c4315823ee52aaf4f9",
    },
}

if "--version" in sys.argv:
    print(VERSION)
    sys.exit()

def fetch_bytes(url):
    with urllib.request.urlopen(url, timeout=30) as r:
        return r.read()

def verify_bytes(name, data, source, expected):
    actual = hashlib.sha256(data).hexdigest()
    if actual != expected:
        sys.exit(f"error: {source} for {name} does not match its pinned SHA-256 "
                 f"(expected {expected}, got {actual})")
    return data

def load_package(name, spec):
    """Return the exact pinned bytes, verifying SHA-256 before caching/use."""
    cache = SRC / f"{name}.js"
    url = f"{CDN}/{name}@{spec['version']}/{spec['path']}"
    if "--offline" in sys.argv:
        if not cache.exists():
            sys.exit(f"error: --offline requires cached src/{name}.js")
        return verify_bytes(name, cache.read_bytes(), f"cached {cache}", spec["sha256"])
    try:
        data = fetch_bytes(url)
    except Exception as e:
        if cache.exists():
            print(f"warning: download of {name} failed ({e}); using verified cached src/{name}.js")
            return verify_bytes(name, cache.read_bytes(), f"cached {cache}", spec["sha256"])
        sys.exit(f"error: cannot download {name} from {url} and no cached copy: {e}")
    data = verify_bytes(name, data, url, spec["sha256"])
    cache.write_bytes(data)
    return data

libs = {name: load_package(name, spec) for name, spec in PACKAGES.items()}
optimizer_bytes = (SRC / "optimizer.js").read_bytes()
optimizer_sha256 = hashlib.sha256(optimizer_bytes).hexdigest()
for name, spec in PACKAGES.items():
    print(f"{name}: {spec['version']} ({spec['sha256']})")
print(f"optimizer: {optimizer_sha256}")

def replace_placeholders(text, mapping, label):
    for placeholder, value in mapping.items():
        if placeholder not in text:
            sys.exit(f"error: {label} is missing placeholder {placeholder}")
        text = text.replace(placeholder, value)
    remaining = sorted(set(re.findall(r"__[A-Z][A-Z0-9_]*__", text)))
    if remaining:
        sys.exit(f"error: {label} still contains unresolved placeholders: {', '.join(remaining)}")
    return text

review_js = replace_placeholders(
    (SRC / "review.js").read_text(),
    {
        "__TS_FSRS_VERSION__": PACKAGES["ts-fsrs"]["version"],
        "__TS_FSRS_SHA256__": PACKAGES["ts-fsrs"]["sha256"],
        "__DOMPURIFY_VERSION__": PACKAGES["dompurify"]["version"],
        "__DOMPURIFY_SHA256__": PACKAGES["dompurify"]["sha256"],
        "__OPTIMIZER_SHA256__": optimizer_sha256,
    },
    "review.js",
)
review_ui = replace_placeholders((SRC / "review-ui.html").read_text(), {"__VERSION__": VERSION}, "review-ui.html")

ID = dict(review="fsrsReview01", ui="fsrsReviewUi1", js="fsrsReviewJs1",
          state="fsrsState001", settings="fsrsSettings1", lib="fsrsTsFsrs01",
          dompurify="fsrsDomPur01", opt="fsrsOptimizr1", about="fsrsAbout0001",
          ex="fsrsExamples", exInline="fsrsExInl001", exCloze="fsrsExClz001",
          exSep="fsrsExSep001", exQuestion="fsrsExQst001", exList="fsrsExLst001", exLines="fsrsExBrk001")

def label(name, value="", pos=10):
    return {"type": "label", "name": name, "value": value, "isInheritable": False, "position": pos}

def note(key, title, ntype, mime, data_file, parents, position, attrs=(), dir_name=None, children=(), archived=True):
    attrs = list(attrs) + ([label("archived", "", 90)] if archived else [])   # helper notes are hidden in the tree
    m = {"noteId": ID[key], "notePath": [ID[k] for k in parents] + [ID[key]], "title": title,
         "notePosition": position, "prefix": None, "isExpanded": bool(children), "type": ntype,
         "mime": mime, "attributes": attrs, "dataFileName": data_file, "children": list(children)}
    if ntype == "text":
        m["format"] = "html"
    if children:
        m["dirFileName"] = dir_name or title
    return m

review_js_note = note("js", "review.js", "code", "application/javascript;env=frontend", "review.js", ["review", "ui"], 10)
review_ui_note = note("ui", "Review UI", "code", "text/html", "Review UI.html", ["review"], 10, children=[review_js_note])
state = note("state", "srs-state", "code", "application/json", "srs-state.json", ["review"], 20,
             attrs=[label("srsState"), label("versioningLimit", "20", 20)])
settings = note("settings", "srs-settings", "code", "application/json", "srs-settings.json", ["review"], 30,
                attrs=[label("srsSettings")])
lib = note("lib", "ts-fsrs", "code", "text/javascript", "ts-fsrs.js", ["review"], 40,
           attrs=[label("fcLib", "ts-fsrs")])
dompurify = note("dompurify", "dompurify", "code", "text/javascript", "dompurify.js", ["review"], 45,
                 attrs=[label("fcLib", "dompurify")])
optimizer = note("opt", "optimizer", "code", "text/javascript", "optimizer.js", ["review"], 50,
                 attrs=[label("fcLib", "optimizer")])
about = note("about", "About and licenses", "text", "text/html", "About and licenses.html", ["review"], 60)

EXAMPLES_INTRO = (
    "<h2>Card format examples</h2>"
    "<p>These notes show each card format trilium-fsrs supports. They are not tagged "
    "<code>#flashcards</code> yet, so they do not appear as cards. Open an example and add "
    "the <code>#flashcards</code> label in its Owned Attributes tab (or copy its text into a "
    "note with that label) to study it, then reload the Flashcards page.</p>"
    "<ul>"
    "<li><b>Inline cards</b> — a line containing <code>Question :: Answer</code> becomes one card.</li>"
    "<li><b>Cloze deletions</b> — <code>{{c1::answer}}</code> hides text; different numbers create "
    "sibling cards, and <code>{{c2::Paris::city}}</code> adds the hint <code>[city]</code>.</li>"
    "<li><b>Paragraph separator (::)</b> — a line containing only <code>::</code> separates a "
    "one-paragraph question from its answer.</li>"
    "<li><b>Multi-paragraph (?)</b> — a line containing only <code>?</code> lets the question and "
    "answer each span several paragraphs; end the block with a horizontal rule or a heading.</li>"
    "<li><b>Lists</b> — each list item containing <code> :: </code> becomes a card.</li>"
    "<li><b>Lines separated by Shift+Enter</b> — each line inside a paragraph (a <code>&lt;br&gt;</code>) "
    "is parsed as its own card.</li>"
    "</ul>"
    "<p>Text, bold, lists, code and images work on both sides of a card. Code blocks are ignored, "
    "<code>::</code> inside inline code is safe, and prose containing <code> :: </code> is read as a card.</p>"
)
EXAMPLES = [
    ("exInline", "Inline cards", "inline", 10, "Inline.html",
     "<p>What is TCP? :: A transport protocol that provides reliable, ordered, and error-checked "
     "delivery of a stream of bytes.</p>"
     "<p><b>What does HTTP stand for?</b> :: <i>HyperText Transfer Protocol</i>, the application-layer "
     "protocol used to transfer web resources.</p>"),
    ("exCloze", "Cloze deletions", "cloze", 20, "Cloze.html",
     "<p>The capital of {{c1::France}} is {{c2::Paris::city}}.</p>"
     "<p>The {{c1::mitochondrion}} produces most of the cell's {{c1::ATP}}.</p>"),
    ("exSep", "Paragraph separator (::)", "separator", 30, "Separator.html",
     "<p>Why does this C++ code fail to compile: <code>std::vector&lt;int&gt; values{1, 2, 3};</code></p>"
     "<p>::</p>"
     "<p>The file uses <code>std::vector</code> without including the <code>&lt;vector&gt;</code> "
     "header, so adding <code>#include &lt;vector&gt;</code> at the top fixes it.</p>"),
    ("exQuestion", "Multi-paragraph (?)", "question", 40, "Question.html",
     "<p>Why might a TCP connection to a web server time out even though the server's firewall "
     "allows port 443?</p>"
     "<p>The server is reachable by ping, and the failure happens only from one client subnet.</p>"
     "<p>?</p>"
     "<p>A ping only proves that ICMP works; the firewall may still be dropping TCP SYN packets "
     "from that subnet.</p>"
     "<p>Check whether the web server is actually listening on port 443 and whether a host-level "
     "firewall or security group allows the subnet.</p>"
     "<p>Also verify that the return route exists, because asymmetric routing can drop the SYN-ACK "
     "before it reaches the client.</p>"),
    ("exList", "Lists", "list", 50, "Lists.html",
     "<ul><li>Which default port does HTTPS use? :: TCP port 443</li>"
     "<li>Which default port does SSH use? :: TCP port 22</li>"
     "<li>Which default port does DNS use? :: UDP port 53 (TCP port 53 for large responses)</li></ul>"),
    ("exLines", "Lines separated by Shift+Enter", "lines", 60, "Lines.html",
     "<p>What is the chemical symbol for water? :: H2O<br>"
     "Which gas do plants absorb from the atmosphere for photosynthesis? :: Carbon dioxide (CO2)<br>"
     "Which organelle performs photosynthesis in plant cells? :: The chloroplast</p>"),
]
example_notes = [
    note(key, title, "text", "text/html", data_file, ["review", "ex"], order,
         attrs=[label("fcExample", value, 10), label("fcExampleOrder", str(order), 20)])
    for key, title, value, order, data_file, _ in EXAMPLES
]
examples = note("ex", "Examples", "text", "text/html", "Examples.html", ["review"], 55,
                children=example_notes)

# The Review render note is the top-level folder: its children hold the UI, the state and the libraries.
review = note("review", "Flashcards", "render", "", "Flashcards.html", [], 10, dir_name="Flashcards",
              attrs=[{"type": "relation", "name": "renderNote", "value": ID["ui"], "isInheritable": False, "position": 10}],
              children=[review_ui_note, state, settings, lib, dompurify, optimizer, examples, about], archived=False)

meta = {"formatVersion": 2, "appVersion": "0.109.0", "files": [review]}

bundled = [
    ("ts-fsrs", PACKAGES["ts-fsrs"]["version"], PACKAGES["ts-fsrs"]["sha256"]),
    ("dompurify", PACKAGES["dompurify"]["version"], PACKAGES["dompurify"]["sha256"]),
    ("optimizer", VERSION, optimizer_sha256),
]
ABOUT = (
    "<h2>trilium-fsrs</h2>"
    '<p>FSRS flashcards for TriliumNext. Source code and documentation: '
    '<a href="https://github.com/dnx04/trilium-fsrs">github.com/dnx04/trilium-fsrs</a>. '
    "Licensed under the GNU Affero General Public License v3.0.</p>"
    "<h3>Bundled libraries</h3><ul>"
    + "".join(
        f"<li><code>{html.escape(name)}</code> version <code>{html.escape(version)}</code>, "
        f"SHA-256 <code>{html.escape(sha)}</code></li>"
        for name, version, sha in bundled
    )
    + "</ul>"
    "<h3>Third-party notices</h3><pre>" + html.escape((HERE / "THIRD-PARTY-NOTICES.md").read_text()) + "</pre>"
    "<h3>GNU Affero General Public License v3.0</h3><pre>" + html.escape((HERE / "LICENSE").read_text()) + "</pre>"
)

files = {
    "Flashcards.html": b"",
    "Flashcards/Review UI.html": review_ui.encode("utf-8"),
    "Flashcards/Review UI/review.js": review_js.encode("utf-8"),
    "Flashcards/srs-state.json": (SRC / "srs-state.json").read_bytes(),
    "Flashcards/srs-settings.json": (SRC / "srs-settings.json").read_bytes(),
    "Flashcards/ts-fsrs.js": libs["ts-fsrs"],
    "Flashcards/dompurify.js": libs["dompurify"],
    "Flashcards/Examples.html": EXAMPLES_INTRO.encode("utf-8"),
    **{f"Flashcards/Examples/{data_file}": html.encode("utf-8")
       for _, _, _, _, data_file, html in EXAMPLES},
    "Flashcards/About and licenses.html": ABOUT.encode("utf-8"),
    "Flashcards/optimizer.js": optimizer_bytes,
}

out = HERE / "trilium-fsrs.zip"
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("!!!meta.json", json.dumps(meta, indent=2).encode("utf-8"))
    for name, content in files.items():
        z.writestr(name, content)
print("wrote", out, f"({out.stat().st_size // 1024} KiB)")
