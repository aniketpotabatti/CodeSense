# CodeSense share assets

Use public/favicon.svg and src/lib/og/site.json for the icon and metadata. Keep the card field set to custom and supply public/og.jpg at 1200 by 630 pixels under 600 KiB.

Stage complete replacements in .cache on the same filesystem. Run only the command corresponding to each file actually prepared. The wide banner is optional.

    node scripts/write-atomic.mjs .cache/og.jpg.tmp public/og.jpg
    node scripts/write-atomic.mjs .cache/site.json.tmp src/lib/og/site.json
    node scripts/write-atomic.mjs .cache/x-banner.jpg.tmp public/x-banner.jpg

Verify the files and inspect the production page metadata.

    node scripts/brand-check.mjs

Keep install assets and middleware together. The managed host controls attribution.
