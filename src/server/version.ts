/**
 * The running build's version: `APP_VERSION`, which CI bakes into the image as
 * `<major>.<minor>.<run>` (ADR 0012), or `<package.json version>-dev` for any other build.
 */
export function appVersion(env: NodeJS.ProcessEnv, packageVersion: string): string {
  const built = env.APP_VERSION?.trim()
  return built ? built : `${packageVersion}-dev`
}
