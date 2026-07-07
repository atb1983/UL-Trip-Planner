"""Finish the previewFn iframe-tier fix for public/index.html bundle only.

Both bundle sites (globalAddNewLogicRulePrompt L9558 + globalEditLogicRule
L10917) use the IDENTICAL single-line 20-space-continuation visual pattern.
We can't disambiguate them via the chain text alone, so we use a uniform
declare-`previewIframe` patch at both sites. The redundant declaration at
the globalAddNewLogicRulePrompt site is harmless (it doesn't shadow the
existing `iframe` local used for `doc` lookup, and the second
`querySelector('#modal-body iframe')` calls the same DOM API so cost is
negligible).

The earlier crash was caused by the assert == 1 check; this script bypasses
that with string.replace() applied directly.
"""

BUNDLE_OLD = """    const previewFn = (typeof window.globalShowGearPreview === 'function' && window.globalShowGearPreview) ||
                    (window.parent && typeof window.parent.globalShowGearPreview === 'function' && window.parent.globalShowGearPreview) ||
                    (window.top && typeof window.top.globalShowGearPreview === 'function' && window.top.globalShowGearPreview);"""

BUNDLE_NEW = """    const previewIframe = document.querySelector('#modal-body iframe');
    const previewFn = (typeof window.globalShowGearPreview === 'function' && window.globalShowGearPreview) ||
                    (previewIframe && previewIframe.contentWindow && typeof previewIframe.contentWindow.globalShowGearPreview === 'function' && previewIframe.contentWindow.globalShowGearPreview) ||
                    (window.parent && typeof window.parent.globalShowGearPreview === 'function' && window.parent.globalShowGearPreview) ||
                    (window.top && typeof window.top.globalShowGearPreview === 'function' && window.top.globalShowGearPreview);"""


def main():
    path = 'public/index.html'
    src = open(path, 'r', encoding='utf-8').read()
    count = src.count(BUNDLE_OLD)
    if count == 0:
        print(f'[{path}] no match found — already patched?')
        return
    print(f'[{path}] found {count} occurrence(s) of 3-tier chain — applying uniform previewIframe fix to all')
    src = src.replace(BUNDLE_OLD, BUNDLE_NEW)
    open(path, 'w', encoding='utf-8').write(src)
    after = src.count(BUNDLE_NEW)
    after_residual = src.count(BUNDLE_OLD)
    print(f'[{path}] replacements applied; new chain count = {after}, residual OLD count = {after_residual}')


if __name__ == '__main__':
    main()
