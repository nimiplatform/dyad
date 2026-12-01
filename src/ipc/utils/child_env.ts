// Project tools inherit normal build settings. Nimi's Host environment belongs
// to the supervised process and carries no authority into a project terminal.
export function projectToolEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([key]) => !key.toUpperCase().startsWith("NIMI_"),
    ),
  );
}
