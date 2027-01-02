/**
 * The docker-compose.yml of a new bridge installation, for the setup page and the install bundle.
 * The same two containers as deploy/synology/docker-compose.yml (#2039): the bridge opens design
 * files, so it never gets the Docker socket. Only the updater has it.
 */

export interface BridgeComposeOptions {
  /** Folder of the designs on the NAS, and where the bridge sees it. */
  designsHostPath: string;
  designsMountPath: string;
  channel?: string;
  cpuShares?: string;
  memLimit?: string;
  watchtower?: boolean;
}

const WATCHTOWER_LABEL = `    labels: ["com.centurylinklabs.watchtower.scope=popdam"]
`;

const WATCHTOWER = `
  watchtower:
    image: containrrr/watchtower
    container_name: popdam-watchtower
    restart: unless-stopped
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
    environment:
      - WATCHTOWER_POLL_INTERVAL=3600
      - WATCHTOWER_CLEANUP=true
      - WATCHTOWER_SCOPE=popdam
${WATCHTOWER_LABEL}`;

export function bridgeCompose(options: BridgeComposeOptions): string {
  const { designsHostPath, designsMountPath, channel = "stable", cpuShares = "1024", memLimit = "2g", watchtower = false } = options;
  return `# PopDAM Bridge Agent — Synology Container Manager
# Import: Container Manager → Project → Create → select this folder
#
# Two containers on purpose. The bridge opens design files, so it must never get the
# Docker socket: a harmful file could then take over the whole NAS. Only the updater has it.
version: "3.8"
services:
  bridge-agent:
    image: ghcr.io/u2giants/popdam-bridge:${channel}
    container_name: popdam-bridge
    restart: unless-stopped
    # Only the rights to read and write staff files and keep their owner, mode and times.
    security_opt: ["no-new-privileges:true"]
    cap_drop: [ALL]
    cap_add: [CHOWN, DAC_OVERRIDE, FOWNER, FSETID]
    logging: &logging
      driver: json-file
      options:
        max-size: "20m"
        max-file: "5"
    env_file: .env
    environment:
      POPDAM_UPDATER_DIR: /updater
    # cpu_shares, not cpus: the Synology kernel does not support the other.
    cpu_shares: ${cpuShares}
    mem_limit: ${memLimit}
    volumes:
      - ${designsHostPath}:${designsMountPath}
      - popdam-data:/data
      - update-request:/updater/request
      - update-status:/updater/status:ro
${watchtower ? WATCHTOWER_LABEL : ""}
  # Does the update that the PopDAM screen asks for, and nothing else. It sees no design files.
  bridge-updater:
    image: ghcr.io/u2giants/popdam-bridge-updater:stable
    container_name: popdam-bridge-updater
    restart: unless-stopped
    network_mode: none
    read_only: true
    security_opt: ["no-new-privileges:true"]
    cap_drop: [ALL]
    logging: *logging
    environment:
      POPDAM_CONTAINER_NAME: popdam-bridge
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - .:/project:ro
      - update-request:/request:ro
      - update-status:/status
${watchtower ? WATCHTOWER : ""}
volumes:
  popdam-data:
  update-request:
  update-status:
`;
}
