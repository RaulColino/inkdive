export interface ManifestInput {
  version: string;
  tag: string;
  repo: string;
  asset: string;
  signature: string;
  notes?: string;
  pubDate?: string;
}

export interface UpdaterManifest {
  version: string;
  notes: string;
  pub_date: string;
  platforms: {
    'darwin-aarch64': { signature: string; url: string };
    'darwin-x86_64': { signature: string; url: string };
  };
}

export function buildManifest(input: ManifestInput): UpdaterManifest;
