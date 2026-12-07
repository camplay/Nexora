export interface ShellWorkspace {
  name: string;
  /** URL root for this workspace, e.g. /app/ridgeline */
  basePath: string;
  /** Short descriptor under the name, e.g. plan or location. */
  subtitle?: string;
  initials: string;
}

export interface ShellUser {
  name: string;
  email: string;
  initials: string;
  role?: string;
}
