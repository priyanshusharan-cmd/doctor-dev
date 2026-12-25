# Releasing

The command-line tool is published to npm as `@priyanshusharan-cmd/doctor-dev`. The unscoped name `doctor-dev` belongs to another project, so never tell people to run `npx doctor-dev`.

## Once

1. Create an npm account named `priyanshusharan-cmd`, or an organization with that name, and turn on two-factor authentication.
2. Publish the first version by hand, because npm links a workflow only to a package that exists:

   ```bash
   cd backend
   npm login
   npm publish
   ```

3. On npmjs.com, open the package settings and add a **trusted publisher**: GitHub Actions, repository `priyanshusharan-cmd/doctor-dev`, workflow `release.yml`, environment `npm`. Allow direct publishing; new configurations start with staged publishing only.
4. In the GitHub repository settings, create an environment named `npm`, and set the Actions variable `NPM_PUBLISH` to `true`.

No npm token is stored anywhere. GitHub proves to npm which workflow is running, and npm attaches a provenance statement to the package.

## Every release

1. Set the same version in `package.json`, `backend/package.json`, `frontend/package.json`, and `backend/src/version.ts`, then run `npm install` in each folder to update the lockfiles.
2. Run `npm run check:package`. It installs the packed tool in an empty folder and scans the demo with it.
3. Merge, then create a GitHub release with the tag `v<version>`. The workflow refuses a tag that does not match.
