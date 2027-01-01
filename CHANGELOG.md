# Changelog

## 0.39.5

- Detect the Codex CLI bundled inside newer ChatGPT apps on macOS, including per-user installations. Compare it with other installed versions even when the background service has a limited PATH.
- See [upgrade instructions](docs/releases/0.39.5.md).

## 0.39.4

- Accept imported MCP connection identifiers in phone delegation rules while preserving reader checks.
- Use the phone's local time in proactive context and deliver tool status to compatible clients.
- Hide standalone timestamp envelopes in execution history without changing stored records.
- Use Windows Task Scheduler directly for installation and startup, and keep pairing intact on task errors.
- See [upgrade instructions](docs/releases/0.39.4.md).

## 0.39.3

- Journal streamed replies and reuse conversation summaries for lists and attachment requests.
- Protect concurrent edits, approvals and active turns across cancellation and deletion.
- Scope phone receipts to one delivery and reuse verified encrypted MCP snapshots.
- Improve recovery, backup retention and notification isolation.
- See [upgrade instructions and verification boundaries](docs/releases/0.39.3.md).

## 0.39.2

- Keep deleted computer collaborators out of Console lists, counts and detail refreshes while retaining synchronization tombstones and saved data.
- Bound proactive phone replica history admission while preserving complete synchronization and delivery evidence.
- See [upgrade instructions and verification boundaries](docs/releases/0.39.2.md).

## 0.39.1

- Recover rootless container readiness without resource limits when cgroup delegation is unavailable.
- Distinguish used, expired and mismatched pairing links.
- Continue Windows Node installation when a directory junction cannot be created.
- Repair Console backup, approval and incremental conversation requests.
- Recover interrupted attachments and terminal approval waits; keep Claude MCP calls alive through human approval.
- See [upgrade instructions and verification boundaries](docs/releases/0.39.1.md).

## 0.39.0

- Recover same-source phone reading after re-pairing, retiring old writers so late snapshots cannot restore outdated access.

- Run container setup correctly through installed release symlinks and Windows junctions; verification failures no longer silently succeed without saving configuration.
- Report Core container verification failures and allow stalled probes to recover.
- Send one visible completion notification for relayed replies.
- Preserve reasoning across API tool continuations and remove echoed timestamp metadata from mobile deliveries.
- Keep Claude Code sessions resident across turns, with isolated approvals and cancellation.
- Execute explicitly delegated phone MCP tools with encrypted credentials, recoverable connections and durable revocation.
- Expose lifecycle-safe computer collaborator removal in the Console.
- See [upgrade instructions and verification boundaries](docs/releases/0.39.0.md).

## 0.38.0

- Unify desktop installation admission and activation recovery.
- Decouple relay execution from notification and retain recoverable results.
- Keep container control asynchronous and verify cleanup before recovery.
- Serve Host while workspace recovery waits, preserving concurrent cancellation.
- See [upgrade instructions and verification boundaries](docs/releases/0.38.0.md).

## 0.37.0

- Resume interrupted conversation attachments from durable chunks without blocking retries behind an old connection.
- Recover Codex initialization, cancelled startup, replica storage publication and proactive scheduling without restarting Host.
- Preserve known unstarted one-time tasks through storage recovery; never rerun a model call to replay storage.
- Run OS credential helpers asynchronously, keep version manifests free of credential IO, and read only the selected profile for model execution.
- Retry transient Windows credential failures, retain accurate timeout diagnostics, and preserve Console startup errors without stale repair attempts.
- See [upgrade instructions and verification boundaries](docs/releases/0.37.0.md).

## 0.36.0

- Add public HTTPS and Tailscale connection-address editing to Windows/Linux Console, including credential-free Host identity checks, revision-checked save, removal and retained drafts after failure.

- Use Docker/Podman-compatible writable mounts in runtime verification, workspace jobs and plugin data volumes.
- Show background container verification stage, executable, image and engine stderr in Windows/Linux Console. Private failure details require an authenticated loopback Host Console and are excluded from the public manifest.

## 0.35.0

- Support macOS 15 (Sequoia) and later; preserve Liquid Glass on macOS 26 and use system material on macOS 15.
- Add encrypted incremental backup snapshots with shared chunks, durable reference admission and retention across backup formats.
- Preserve and display optional source-plugin author credits in all Console editors.
- Refresh Windows/Linux conversation messages and pending approvals incrementally without rebuilding the full history or replacing the composer.
- Reject invalid and unknown backup deletions before durable mutation.
- Fix container readiness under restrictive service umask and private Linux TMPDIR, retaining sandbox limits.
- Diagnose interrupted turn uploads before admission without logging private content.
- See [upgrade instructions and validation scope](docs/releases/0.35.0.md).

## 0.34.1

- Keep the configured macOS container executable, images and resource settings across upgrades when Docker/Podman is stopped or absent from the installer PATH. Fresh detection resolves standard macOS CLI locations to an absolute path. Console distinguishes unconfigured, checking and configured-but-unavailable environments.
- Add remote connection addresses in Mac Console's Overview → Node settings. Additional Tailscale and public HTTPS origins are revision-checked, durable and published alongside the primary LAN route. Older name-only clients preserve them; removal is explicit.
- Check a remote address against the connected Host's public manifest identity without sending the paired credential. A check from the Mac does not prove phone reachability. No automatic Tailscale detection or tunnel/reverse-proxy setup is added.
- See [upgrade steps and validation](docs/releases/0.34.1.md). Phone and Host updates remain separate.

## 0.34.0

- Run computer collaborators with Claude Code. Host drives an installed Claude Code CLI under the same operating-system user through print mode, stream-json, session resume and a per-turn stdio MCP bridge for Host tools, approvals and attachments; the CLI owns login (`claude auth login`). `claude-code` now reports `executesTurns: true` and can be chosen for new and existing collaborators. Accepted with a real subscription login for replies, approvals, session resume and cancellation; see the [integration record](docs/claude-code-integration.md).
- A Host upgraded by a pre-0.32 fixed-list upgrader starts without the Claude Code adapter files and reports the driver as `driver-files-missing` instead of failing to start; the next upgrade installs them.
- Respect a computer collaborator's proactive rule `notificationsEnabled`: a rule with notifications off no longer alerts registered phones when its turn completes; the reply stays in the Host conversation. Each proactive turn records the choice as `notify`. Proactive turns run for a phone collaborator are unchanged, since their push also carries the delivery.


- Keep accepted executions and completed replies available after phone disconnection, with paged execution history. Restart recovery retains uncertain results without automatically replaying external actions.
- Move execution and delivery records to independent durable storage, retaining the original ledger backup and supporting interrupted migration recovery. Migrated instances refuse rollback to older Hosts that cannot read the new format; the original backup does not include tasks created after upgrade.
- Separate connecting to an existing Host from updating Console-managed Core on macOS; show the running version and isolate credentials per instance. Fix installation paths, driver refresh and streaming chat stability.
- Consolidate canonical sources and generated runtime payloads while preserving pairing, collaborators, conversations, provider profiles and encrypted credentials. Import legacy Linux credentials once, with existing credentials taking precedence; failed imports do not silently clear keys.
- Include release identity metadata in Linux Core archives. Windows remains an unsigned preview; installed lifecycle CI does not replace real Windows Claude Code subscription-account acceptance.
- See [installation, upgrade and validation details](docs/releases/0.34.0.md). Phone and Host updates are separate.

## 0.33.1

- Make `aru-selfhost upgrade` resolve the latest stable release instead of reinstalling the recorded ref or bundle; `--ref REF` applies to that run only. Add `upgrade.sh` so an installation whose old control script keeps reinstalling its recorded version can move to the stable release once, keeping its profile and data.
- Retry GitHub downloads during upgrade and give up on stalled transfers instead of hanging. Leave the installation unchanged when release lookup or download fails, and restore the previous configuration files and release pointers when an install fails before committing.
- Write `release.json` on VPS and source installs too, so `releaseVersion` is reported instead of unknown.
- Store headless Linux (VPS) provider keys in a service-owned encrypted store under `/var/lib/aru-selfhost/provider-secrets`, importing accessible Secret Service keys once and flagging the rest on their profiles for re-entry. Add `aru-selfhost reset-provider-keys` for a permanently lost master key. Desktop installs are unchanged.
- Fix listing agent drivers on Node.js 18, which failed with `WebSocket is not defined` and left the phone's collaborator creation without execution methods. Reading the Codex driver status no longer needs a global `WebSocket`; running Codex still does.
- Protocol remains `stub-0.30`; no data migration. See [installation and upgrade details](docs/releases/0.33.1.md).

## 0.33.0

- Let a paired phone delete a computer collaborator (`DELETE /aru/v1/hosted-collaborators/:id`, revision-checked and replay-safe). The Host refuses with `collaborator.delegated` while the collaborator still runs a phone's proactive messages, and with `collaborator.busy` while a task runs unless the request sets `stopActiveTurns: true`; then it cancels those turns first and deletes only if no new task started meanwhile.
- Persist a per-collaborator `approvalMode` (`confirm` or `always_allow`). `always_allow` answers driver approvals and non-read-only tool calls without waiting, including in unattended proactive turns; it is read again at each action, so switching back to `confirm` applies to the next one. Proactive turns the Host runs for a phone collaborator follow the setting of the computer collaborator that executes them.
- Accept PNG, JPEG or WebP avatars on computer collaborators.
- Replace the shared memory exchange with read-only, source-labelled reading of the phone's records (`aru.residence-reading.v1`), kept outside the computer collaborator's own cognition.
- Advertise `residenceReadingProtocol` and `collaboratorManagementProtocol` during discovery so Aru can tell when the Host needs an update.
- Seal a reply preview for the paired phone into collaborator and relay result notifications, and use it in Live Activity completion alerts; the phone decrypts it locally. Phones without a registered preview key keep the generic text.
- Mark each agent driver with `executesTurns` and refuse to create a collaborator on a driver the Host cannot run (`agent_driver.not_executable`). Claude Code is still detected and listed but is not offered for collaborators yet.
- Report the installed release (from `release.json` beside Host Core) as `releaseVersion` in the manifest and diagnostics, so a paired phone can show it and compare it with the latest release; `serverVersion` stays the protocol identity.
- Continue recurring proactive messages for a phone from the Host's own earlier deliveries while the phone has not synced them yet, instead of writing each one as if the previous never happened. Continued messages use the id the phone imports them under, so they still append in order.
- Stop proactive turns a computer collaborator runs for a phone when deleting it with `stopActiveTurns`.
- Find the Codex bundled with the ChatGPT desktop app.
- Bundle cognition sources into the fixed-name payloads so upgrades from installed 0.31.x keep working.
- Add `POST /aru/v1/mobile-collaborator-replicas/:sourceCollaboratorId/revoke` so a paired phone can return proactive-message execution from the Host to itself. The Host records the revoked epoch in the replica ledger, stops scheduling that epoch, refuses stale re-syncs of it, and no longer records deliveries for tasks of that epoch that finish after the revocation; a newer grant with a higher epoch takes over again. Needs Aru with the "切回这台手机" control; older phones are unaffected.
- Protocol remains `stub-0.30`. See [installation and upgrade details](docs/releases/0.33.0.md).

## 0.32.1

- Fix relay requests being rejected with HTTP 400 once a conversation grows: the Base64 check used a repeated-group regexp that overflowed V8's stack on large bodies, so the phone silently fell back to generating locally and the reply was lost when Aru left the foreground. Validation now decodes and re-encodes instead.
- Record why a relay request was rejected (validation category and encoded size) in the Host log, without request content.
- Wake the submitting phone when a relayed conversation turn finishes and has not been acknowledged yet, so the reply is already in the conversation when Aru is reopened. The push carries only the Host identity, the phone conversation id and the turn id; relay-registered phones go through the official relay, direct registrations through APNs. Needs Aru 0.3 (202609220010) or newer; older phones ignore the push.
- Protocol remains `stub-0.30`; no data migration. See [installation and upgrade details](docs/releases/0.32.1.md).

## 0.32.0

- Manage model API profiles from a paired iPhone and create computer collaborators there; keys stay in the OS secret store, creation is replay-safe, and moving a keyed profile to another origin asks for the key again.
- Run keyless (`authMode: none`) profiles, including on a Host without secret storage.
- Register result notifications on the official relay route (message route only, no reply text) alongside direct APNs tokens, and mark remote notifications `content-available`. Relay delivery also needs Aru from TestFlight 0.3 (202609160540) and the relay update that accepts Host result routes.
- Fix Linux Secret Service detection, add idempotent plugin install receipts, and remove Windows uninstall junctions before deleting release targets.
- Build Host Core from modular `src/` sources into the fixed-name payloads an installed 0.31.x upgrader already knows, and separate relay protocol checks from raw response storage.
- Protocol remains `stub-0.30`; no data migration. See [installation and upgrade details](docs/releases/0.32.0.md).

## 0.31.4

- Fix Windows / Linux desktop Console conversation sending and approval decisions: the Console issued `PUT` while Host Core only serves `POST`, so every send since 0.31.0 failed with `route.unknown`. macOS Console was not affected.
- Stop failing whole direct model-API turns on unreadable tool arguments: accept object-typed and empty arguments from relays, hand malformed JSON back to the model as a tool error so it can re-issue the call, and report `max_tokens` truncation of tool arguments as the actual cause instead of "模型返回了无法读取的工具参数".
- Reject truncated tool batches before execution even when argument text is empty or valid JSON; reject arrays, null and scalar argument values without coercing them into empty arguments. Normalize Anthropic non-stream tool-use replay to object inputs while returning the original parse failure as a tool error, preserving call identities and other content blocks.
- Fix Windows driver detection for npm-installed Codex and Claude Code: Node refuses to spawn the npm `.cmd` shim without a shell (`EINVAL`), which the probe reported as `version-probe-failed` and then stopped searching. The Host now launches the shim's JavaScript entry with its own Node (no cmd.exe, safe with non-ASCII user directories), keeps trying later candidates, and records the underlying error in `failureDetail`.
- See [installation and upgrade details](docs/releases/0.31.4.md).

## 0.31.3

- Preserve unreadable or structurally invalid Host state and stop startup instead of replacing it with an empty identity.
- Check state before installation switches releases; failed checks cannot trigger rollback into an older reader.
- Explain state-read failures in desktop Consoles and retain retry after repair.
- See [installation and upgrade details](docs/releases/0.31.3.md).

## 0.31.2

- Accept valid native archive versions in encrypted backups while retaining envelope validation.
- Unify Windows restarts through instance-scoped stop and cleanup.
- Bound container readiness requests and distinguish unavailable service from unavailable runtime.
- Admit desktop initiative routes and propagate Windows firewall creation failures.
- See [installation and upgrade details](docs/releases/0.31.2.md).

## 0.31.1

- Give the signed macOS Console its own checked-in high-resolution Aru Host icon, bundle it explicitly, and declare the productivity-app identity in the application metadata.
- Include the paired private-network sender admission published after 0.31.0; desktop Host protocol remains `stub-0.30` and Windows remains an unsigned preview.
- See [installation and upgrade details](docs/releases/0.31.1.md).

## Sender utility update · 2026-09-12

- Allow the standalone wake sender to submit encrypted events to paired LAN/Tailscale HTTP endpoints; retain HTTPS and redirect rejection.
- Verify a real local HTTP submission. Desktop packages remain 0.31.0; phone-side admission requires an updated phone client.

## 0.31.0

- Add an explicitly unsigned Windows x64 preview with current-user installation, DPAPI credentials, pairing, and lifecycle verification.
- Separate phone project/page identities from computer model execution.
- Add optional container onboarding and verified Node/Python/Shell setup to desktop Consoles.
- Explain container-only status semantics and preserve old fixed-file Host payload compatibility.
- Keep protocol `stub-0.30`; see [installation and upgrade details](docs/releases/0.31.0.md).

## 0.30.3

- Fix missing collaborator avatars in the packaged macOS app by resolving its bundled resources correctly.
- Verify all 36 preset avatars and localization with the SwiftPM resource fallback unavailable before signing the app.
- Host protocol remains `stub-0.30`; no iPhone/TestFlight update is required for this desktop fix.

## 0.30.2

- Retain a no-runtime compatibility payload for the short-lived 0.30.0 fixed-file-list VPS installer, while keeping the real attachment owner in the conversation payload understood by 0.29 installers.

## 0.30.1

- Keep the conversation attachment owner inside the existing conversation payload so a VPS running the 0.29 installer can upgrade directly without omitting a newly introduced runtime module.

## 0.30.0

- Add authenticated, conversation-scoped attachment upload and download for computer collaborators, with durable byte storage, integrity checks, bounded message binding, and old-client text summaries.
- Let Codex receive managed image and audio inputs plus immutable workspace file paths; direct API profiles admit only the native attachment types their provider protocol can represent.
- Let computer collaborators explicitly attach a regular workspace file to their reply, while paired phones can import photos or files, remove pending uploads, send attachment-only messages, preview returned attachments, and share them.
- Include the attachment owner in every macOS, Linux desktop, and VPS Host Core payload and verify installer/package contents so published bundles cannot omit the runtime module.

## 0.29.5

- Move External Wake Bridge APNs authority out of user-operated Hosts: each Host now receives only an anonymous route id and route-scoped wake token, while the official minimal relay alone keeps the APNs provider key and device token.
- Make Host-to-relay wake requests content-free and idempotent through an opaque HMAC request identity; encrypted event bodies remain only in the user Host mailbox until the phone fetches and decrypts them.
- Migrate unreleased direct-APNs bridge registrations once, advertise the v2 registration contract in the Host manifest, and keep relay failures retryable without replaying or duplicating the encrypted event.

## 0.29.4

- Add the encrypted external wake bridge used by collaborator-owned Aru triggers, with endpoint-scoped fetch and submit credentials, idempotent ciphertext admission, bounded retention, and phone-side decryption.
- Add the v2 reference sender so external services can seal and submit event text without choosing a collaborator, conversation, or system role.
- Include the bridge in macOS, Linux desktop, and VPS Host Core payloads and verify both the server route and sender contract in CI.

## 0.29.3

- Advertise the exact provider protocols accepted by durable conversation-turn relay so phones can decide whether Host can own a turn before submitting it.
- Accept native Claude, ChatGPT Codex, and Kimi subscription routes in addition to the existing OpenAI-compatible and Anthropic Messages routes without flattening their protocol identities.

## 0.29.2

- Let a phone-owned collaborator publish a bounded, read-only execution replica to Host so scheduled proactive turns can finish while the phone sleeps; the phone remains authoritative and imports each stable delivery idempotently or branches when its conversation head has moved.
- Deliver completed replica replies through the existing per-device APNs route without turning Host into a second phone-chat database.
- Preserve provider reasoning summaries in the computer-collaborator event ledger without persisting raw private reasoning.
- Make macOS Host upgrades wait for the previous LaunchAgent to stop and remove the artificial plugin-runtime startup timeout that could temporarily disable a healthy runtime.

## 0.29.1

- Recover computer collaborators when Codex becomes available after Host startup, while keeping passive driver status reads free of executable probes.
- Replace private-style test fixture identities with neutral examples.

## 0.29.0

- Add Host-owned one-shot and recurring initiative rules, owner-bound collaborator tools, Mac/Linux Console controls, and completed-turn APNs delivery to separately registered paired phones.
- Add Host-owned page projects that can start empty or clone a `github.com` repository into one managed checkout, expose Git state to clients, save immutable `.tar.gz` artifact checkpoints, and publish the selected build directory to the phone as a separate action.
- Keep checkpoint, phone publication, and Git push as three explicit boundaries: checkpoints exclude `.git`, phone releases are immutable surface bundles, and Host does not push repository commits on the user's behalf.
- Extend the ordinary Chinese guide and operator reference for multiple paired phones, proactive messages, notification readiness, GitHub page projects, artifacts, and source-versus-stable-release status.
- Scope Console refresh publication to the owning surface, so one background or local mutation no longer invalidates every unrelated Host view.

## 0.28.1

- Add the ordinary-user Debian/Ubuntu desktop distribution for `x64` and `arm64`, with an Electron Borrowed Light Console and matching embedded Host Core.
- Install Host Core as a versioned current-user `systemd --user` service on first launch, preserve durable data on upgrade/ordinary uninstall, and keep a healthy previous-release rollback target.
- Store Console and provider credentials through Linux Secret Service with no plaintext fallback.
- Verify source, dependency audit, installer preservation, package metadata/content, and matching-architecture `apt install` before a combined Mac/Linux release is published.

## 0.28.0

- Add the ordinary-user macOS distribution: universal Aru Host app, embedded matching Host Core, Developer ID signing, Apple notarization, stapling, Gatekeeper verification, and `.dmg` release metadata.
- Install or upgrade the embedded Host Core automatically in the current user account while preserving durable collaborators, conversations, pages, permissions, and settings.
- Check the stable GitHub release channel from the app and offer the matching notarized `.dmg` when an update is available.
- Publish the complete current Host Console resources, collaborator surfaces, tests, and reproducible release workflow.

## 0.28.0-preview.1

- Publish Host Core as a standalone repository for current Aru TestFlight clients.
- Include macOS LaunchAgent and Linux systemd installers with hash-verified release bundles.
- Include paired-device trust, encrypted backup vault, MCP gateway, plugin workshop, isolated workspaces, persistent jobs and verified artifacts.
- Include computer-hosted collaborators with Codex and direct model API drivers, durable conversations, approvals, cognition, and versioned phone pages.
- Include the native macOS Host Console source and tests. A notarized binary distribution is not part of this preview.
