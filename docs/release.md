# CodeSense releases

## Prepare the candidate

1. Inspect staged and unstaged changes separately. Include the proposed files in the staging manifest. Keep credentials, node_modules, local overrides, caches and screenshots out of Git.
2. Update package.json and both root version fields in package-lock.json together. For a future bump use npm version with --no-git-tag-version. Move changes into a dated CHANGELOG.md section and keep Unreleased available.
3. Follow [verification](verification.md) in a clean checkout. Review files omitted from the candidate and inspect the final staged diff. Ensure the editor shows the expected version.

## Publish only with approval

Commit the reviewed files, then tag that exact commit with v followed by the package version. Verify where the tag points before pushing the commit and tag. The read-only workflow checks pull requests and pushes to main. A version tag also has to match the package version. CI creates no commits, tags or deployments.

If a tag has already been published, prepare a new patch for fixes. Roll back a deployment using the last known working artifact. Keep the existing tag intact.
