// A page that the visitor's browser translates keeps working (T-14229).
//
// Page translators (Safari, Chrome, extensions) take the text nodes React made
// out of the page and put their own elements in their place. The next time
// React removes such a text, or inserts something before it, the DOM throws
// NotFoundError and the whole page falls to its error screen. Seen on our own
// pages as CARAMEL-2M, -4Q, -4R and -5E.
//
// The script runs in <head>, before React, and changes two DOM calls for
// exactly that case:
//   - the text is gone or sits deeper: removing it is not an error,
//   - the place to insert before is gone: insert at the wrapper, or at the end.
// Everything else still throws as before, so a real fault stays loud. The first
// time it helps it says so in the console, which error reports carry along.
export const TRANSLATED_PAGE_GUARD_SCRIPT = `(() => {
    const proto = Node.prototype;
    const remove = proto.removeChild;
    const insert = proto.insertBefore;
    let told = false;
    const tell = () => {
        if (told) return;
        told = true;
        console.warn("[caramel] a page translator changed the text on this page; continuing");
    };
    const moved = (parent, node) =>
        node instanceof Node &&
        node.parentNode !== parent &&
        (parent.contains(node) || (node.nodeType === 3 && node.parentNode === null));
    proto.removeChild = function (child) {
        if (!moved(this, child)) return remove.call(this, child);
        tell();
        if (child.parentNode) remove.call(child.parentNode, child);
        return child;
    };
    proto.insertBefore = function (node, before) {
        if (!before || !moved(this, before)) return insert.call(this, node, before);
        tell();
        let place = before.parentNode ? before : null;
        while (place && place.parentNode !== this) place = place.parentNode;
        return insert.call(this, node, place);
    };
})();`
