// =============================================================================
// tool/library/lib/chapters.mjs
//
// Cuts a long text into chapters at its headings. The reader lays out one
// content document at a time, so a whole novel in one file makes every page
// turn slow; each heading of the chosen kind starts a new file. Whatever comes
// before the first heading stays at the start of the first chapter.
// =============================================================================

// Splits the children of `root` at the top-level nodes that are, or wrap, an
// element matching `headingSelector`. Returns [{ title, nodes }]. With no
// heading the whole text is one chapter titled `fallbackTitle`.
export const splitAtHeadings = (root, headingSelector, fallbackTitle) => {
    const starts = new Map();
    for (const heading of root.querySelectorAll(headingSelector)) {
        const top = findTopLevel(root, heading);
        if (top && !starts.has(top)) {
            starts.set(top, heading.textContent.replace(/\s+/g, ' ').trim() || fallbackTitle);
        }
    }
    const chapters = [];
    // `titled` is false until the chapter has a heading of its own; `filled`
    // is false until it has text other than headings, so a 大見出し directly
    // followed by a 中見出し starts one chapter titled with both.
    let current = { title: fallbackTitle, nodes: [], titled: false, filled: false };
    for (const node of [...root.childNodes]) {
        if (!starts.has(node)) {
            current.nodes.push(node);
            current.filled ||= hasContent([node]);
        } else if (current.filled) {
            chapters.push(current);
            current = { title: starts.get(node), nodes: [node], titled: true, filled: false };
        } else {
            const title = current.titled ? `${current.title} ${starts.get(node)}` : starts.get(node);
            current = { title, nodes: [...current.nodes, node], titled: true, filled: false };
        }
    }
    if (current.filled || current.titled || chapters.length === 0) {
        chapters.push(current);
    }
    return chapters.map(({ title, nodes }) => ({ title, nodes }));
};

const findTopLevel = (root, node) => {
    let current = node;
    while (current && current.parentNode !== root) {
        current = current.parentNode;
    }
    return current;
};

const hasContent = (nodes) =>
    nodes.some((node) => (node.nodeType === 1 && (node.textContent.trim() !== '' || node.querySelector?.('img'))) || (node.nodeType === 3 && node.textContent.trim() !== ''));
