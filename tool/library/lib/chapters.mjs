// =============================================================================
// tool/library/lib/chapters.mjs
//
// Cuts a long text into chapters at its headings. The reader lays out one
// content document at a time, so a whole novel in one file makes every page
// turn slow; each heading of the chosen kind starts a new file. Whatever comes
// before the first heading stays at the start of the first chapter.
// =============================================================================

export class ChapterSplitter {
    // Splits the children of `root` at the top-level nodes that are, or wrap,
    // an element matching `headingSelector`. Returns [{ title, nodes }]. With
    // no heading the whole text is one chapter titled `fallbackTitle`.
    splitAtHeadings(root, headingSelector, fallbackTitle) {
        const starts = this.findStarts(root, headingSelector, fallbackTitle);
        const chapters = [];
        // `titled` is false until the chapter has a heading of its own;
        // `filled` is false until it has text other than headings, so a
        // 大見出し directly followed by a 中見出し starts one chapter titled
        // with both.
        let current = { title: fallbackTitle, nodes: [], titled: false, filled: false };
        for (const node of [...root.childNodes]) {
            if (!starts.has(node)) {
                current.nodes.push(node);
                current.filled ||= this.hasContent(node);
            } else if (current.filled) {
                chapters.push(current);
                current = { title: starts.get(node), nodes: [node], titled: true, filled: false };
            } else {
                current = this.addHeading(current, node, starts.get(node));
            }
        }
        if (current.filled || current.titled || chapters.length === 0) {
            chapters.push(current);
        }
        return chapters.map(({ title, nodes }) => ({ title, nodes }));
    }

    // Maps each top-level node that starts a chapter to its title.
    findStarts(root, headingSelector, fallbackTitle) {
        const starts = new Map();
        for (const heading of root.querySelectorAll(headingSelector)) {
            const top = this.findTopLevel(root, heading);
            if (top && !starts.has(top)) {
                const text = heading.textContent.replace(/\s+/g, ' ').trim();
                starts.set(top, text === '' ? fallbackTitle : text);
            }
        }
        return starts;
    }

    // A heading straight after another joins the chapter the first one opened.
    addHeading(current, node, heading) {
        const title = current.titled ? `${current.title} ${heading}` : heading;
        return { title, nodes: [...current.nodes, node], titled: true, filled: false };
    }

    findTopLevel(root, node) {
        let current = node;
        while (current && current.parentNode !== root) {
            current = current.parentNode;
        }
        return current;
    }

    hasContent(node) {
        if (node.nodeType === 3) {
            return node.textContent.trim() !== '';
        }
        return node.nodeType === 1 && (node.textContent.trim() !== '' || Boolean(node.querySelector?.('img')));
    }
}

export const chapterSplitter = new ChapterSplitter();
