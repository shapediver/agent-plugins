# M1: signing the `.mcpb` (decision D11)

Status: research written 2026-12-02 on branch `task/SS-10661` for decision D11 in [m1-implementation.md](m1-implementation.md) (WP9). Nothing in this file touches ShapeDiver's real keys or certificates, and nothing was installed into Claude Desktop. Everything marked "tested" was run with a throwaway certificate; everything marked "reported" comes from public issues or docs and was not reproduced here; "to check" is for the owner (see "Checks for the owner").

## Summary

1. **The locked CLI cannot produce a usable signed bundle.** `mcpb sign` (2.1.2, the latest npm release, December 2025) appends the signature without declaring it in the zip's comment length. A strict zip reader rejects the result (tested here with `yauzl`: "Invalid comment length"); Claude Desktop uses such a reader, so a bundle signed by 2.1.2 is reported as not installable in Desktop (issues #194, #278). The fix is on `main` since March 2026 (PR #204) but was never released. `mcpb verify` 2.1.2 reports every signed bundle as "not signed" (tested). So the `sign` job of `.github/workflows/release.yml` fails at `mcpb verify`, and if it did not, the bundle would not install.
2. **Claude Desktop cannot recognise any signature today, on either OS.** The verifier inside the installed Claude Desktop (7.37095.0, macOS) is the same code with the same unimplemented `forge` PKCS#7 `verify()`, which always throws and is caught as "unsigned" (read from its `app.asar`; the same defect is reported in `anthropics/mcpb` issues #260, #276, #277, #305). The signature has no visible effect: no badge, no warning dialog, only a log line. The one place it matters is the optional admin policy `isDesktopExtensionSignatureRequired`, and with the defect that policy refuses every extension, signed or not.
3. **Anthropic's directory is not a reason to sign.** The directory no longer accepts `.mcpb` submissions; local servers go in through plugins, and Desktop does not check a `.mcpb` that a plugin bundles. Neither page mentions signing.
4. **Which certificate:** the Windows certificate "ShapeDiver GmbH" is the better single identity, if it is a normal public DigiCert code-signing certificate. DigiCert's roots are in the macOS trust store, and macOS accepted a public Developer ID chain for code signing in my test, so the same mechanism accepts a public Authenticode chain. The Apple Developer ID certificate verifies on macOS (tested) but is unlikely to be trusted for code signing on Windows (to check) and is meant for Mac software.
5. **Keys on hardware or in a cloud HSM** cannot be used by `mcpb sign` (PEM only; Anthropic confirmed the gap and has no fix). A small own signer around `openssl cms` works with any key `openssl` can reach (PKCS#11, provider, engine) and produces a bundle that strict readers accept (tested with a PEM key, prototype in the appendix). Microsoft signs the Azure MCP Server bundle this way through its own signing service.
6. **Recommendation for D11:** do not make a certificate-signed `.mcpb` a condition for the M1 release. Ship M1 with the SHA-256 sums the workflow already makes plus a GitHub build attestation, and prepare the signer so that signing with the Windows certificate (option a) can be switched on once the owner knows the certificate's key custody and Anthropic's verifier works. Details and the switch conditions are under "Recommendation".

## 1. What Claude Desktop does with a signature

| Question | Finding | Basis |
|---|---|---|
| Does Desktop check a signature? | Yes, on install, preview and update. It calls `verifyMcpbFile`: extracts the `MCPB_SIG_V1` block, parses the PKCS#7, then checks the certificate chain with the OS: `security verify-cert -p codeSign` (macOS), PowerShell `X509Chain` with the code-signing OID and online revocation, entire chain (Windows), `openssl verify -purpose codesigning` (Linux). Same code as `sign.js` in the CLI. | Read from the installed `app.asar` (Claude 7.37095.0, macOS, 2026-11-24); strings for `verify-cert`, `-p codeSign`, `1.3.6.1.5.5.7.3.3`, `MCPB_SIG_V1` present. |
| Does it ever return "signed" or "self-signed"? | **No.** Before the chain check it calls `p7.verify(...)` of `node-forge`, which throws "PKCS#7 signature verification not yet implemented"; the `catch` returns `{status: "unsigned"}`. The string and the `catch` are both in the installed app. | Installed `app.asar`; [mcpb #260](https://github.com/modelcontextprotocol/mcpb/issues/260), [#276](https://github.com/modelcontextprotocol/mcpb/issues/276), [#277](https://github.com/modelcontextprotocol/mcpb/issues/277), [#305](https://github.com/modelcontextprotocol/mcpb/issues/305). Fix PRs [#195](https://github.com/modelcontextprotocol/mcpb/pull/195), [#255](https://github.com/modelcontextprotocol/mcpb/pull/255), [#286](https://github.com/modelcontextprotocol/mcpb/pull/286) are open and unmerged (last activity August to October 2026). |
| What does the user see for signed, self-signed, unsigned? | Nothing different. The app's log says `Installing signed extension from publisher: …` or warns `Installing unsigned extension from …`; no dialog text or badge for signature state exists in the app's message catalogue (searched for "signed", "signature", "verified", "publisher"). Only the policy message below exists. The status and hash are also sent to Anthropic's allowlist check (`checkCanInstall`, organisation allowlist), what it does with them is not visible. | Installed `app.asar`. A signed or self-signed bundle currently behaves exactly like an unsigned one; a signed one made with `mcpb sign` 2.1.2 does not install at all (section 2). |
| Does it block unsigned bundles? | Only when an administrator sets the device key `isDesktopExtensionSignatureRequired` (also shown in Organization settings as "Require signed extensions"): "This extension isn't signed. Ask your administrator to allow it or install a signed version." Default is off. Already installed extensions keep working. Desktop does not check a `.mcpb` that a plugin bundles. | [Manage desktop extensions](https://claude.com/docs/connectors/custom/desktop-extensions-admin.md), [extensions (managed configuration table)](https://claude.com/docs/third-party/claude-desktop/extensions.md). |
| Windows vs macOS vs version? | Same JavaScript on both; only the chain check differs by OS (above). I found no report of a version that works: issue #194 (Desktop 1.1.3647, February 2026), #278 (June 2026, Windows), #305 (4.4212.0, November 2026) and my read of 7.37095.0 all show the same stub. | As above. Not tested on Windows. |
| Does the Anthropic directory (M4) require signing? | No. "Desktop extension listings in the directory are deprecated, and the directory no longer accepts MCPB submissions"; a local server goes in a plugin ("Submit your plugin"). The submission page does not mention signing. | [Build with MCPB, "Distribute"](https://claude.com/docs/connectors/building/mcpb.md), [Submit your plugin](https://claude.com/docs/plugins/submit.md). |

So for ShapeDiver today a certificate signature on the `.mcpb` is a promise to administrators who will turn the policy on once Anthropic fixes the verifier, not something the end user sees.

## 2. How `mcpb sign` and `mcpb verify` work (2.1.2)

Read in `packaging/mcpb-cli/node_modules/@anthropic-ai/mcpb/dist/node/sign.js`; the spec is [CLI.md, "Signature Structure"](https://github.com/modelcontextprotocol/mcpb/blob/main/CLI.md).

- **Format.** The zip bytes, then `MCPB_SIG_V1`, a 4-byte little-endian length, the DER PKCS#7 `SignedData` (detached, SHA-256, signing time, certificate and optional intermediates embedded), then `MCPB_SIG_END`. Detached means the zip stays unchanged and the signature covers every byte before `MCPB_SIG_V1`.
- **One signature only.** `extractSignatureBlock` takes the last `MCPB_SIG_END` and the nearest `MCPB_SIG_V1` before it. There is one block and one signer; the verifier uses `certificates[0]` as the signing certificate. A second block would be ignored or break the parse. A bundle cannot carry a Windows and a macOS signature. (Embedding two certificates in one block does not help: only the first is judged.)
- **Verify.** Chain check against the OS trust store as in section 1, using the embedded certificates as intermediates; if the chain is not trusted the status is `unsigned` (a self-signed root only counts if it is in the trust store, then it is called `self-signed` when issuer CN equals subject CN). Revocation is checked online on Windows only. Time stamps are not used: the chain is judged at the time of verification, so a bundle stops verifying when the certificate expires.
- **Not the same as the Desktop verifier?** It is the same code (section 1), so what the CLI says is what Desktop would conclude if both worked.

**Tested here** (throwaway root CA and leaf with the code-signing EKU, bundle packed from this branch, all in the scratchpad):

| Test | Result |
|---|---|
| `mcpb sign … --cert leaf.pem --key leaf.key -i ca.pem` (2.1.2) | "Successfully signed". |
| Strict zip read of that file (`yauzl`) | **Rejected**: "Invalid comment length. Expected: 2891. Found: 0." The unsigned bundle passes. This is the error users report from Desktop (#194, #278). |
| `mcpb verify` on it | "ERROR: Extension is not signed." Calling `p7.verify` directly: "PKCS#7 signature verification not yet implemented." `signerInfos` is empty after parsing, so the digest check never runs either. |
| `security verify-cert -p codeSign` with the throwaway CA given as anchor (`-r`) | Succeeds, for the CA-issued leaf and for a self-signed code-signing certificate. Without an anchor: `CSSMERR_TP_NOT_TRUSTED`. So the chain half of the check works, as it does on a real chain (section 3). |
| The CLI's own `extractSignatureBlock` and forge parse of a bundle from my own signer | Block found, PKCS#7 parses, 2 certificates; only the missing `verify` stops it. |
| Fix on `main` (PR #204) | Declares the block in the zip comment, but signs the bytes **before** that edit and stores the edited bytes, so a correct verifier cannot match them (#260 point 3, PR #255 repairs this). Not released. |

Anthropic acknowledged the EOCD problem ([#194](https://github.com/modelcontextprotocol/mcpb/issues/194), 2026-03-12) and the missing HSM support ([#71](https://github.com/modelcontextprotocol/mcpb/issues/71), 2026-03-13); there is no release since 2.1.2 and no maintainer reply on the verifier issues.

**Consequence for this repository:** locking 2.1.2 (X08) is right for packing, but WP9's signing and verification steps cannot use it. The Linux chain check also fails for a second reason: `openssl verify -purpose codesigning` is not a valid purpose name on OpenSSL 3.0, the version on `ubuntu-latest` ([#307](https://github.com/modelcontextprotocol/mcpb/issues/307)).

## 3. Options for ShapeDiver's two identities

Chain facts, tested on macOS 27.2.1: `security verify-cert -c <leaf> -c <intermediate> -p codeSign` with no extra anchor accepts the Developer ID Application chain of an installed app (Anthropic PBC's: Developer ID Application → Developer ID Certification Authority G2 → Apple Root CA); the leaf has the code-signing EKU. The macOS system root store contains DigiCert Trusted Root G4, DigiCert Global Root G2, Global Root G3, Global Root CA and High Assurance EV Root CA (checked with `security find-certificate` in `SystemRootCertificates.keychain`), not DigiCert Assured ID Root CA, and none of Microsoft's roots (Microsoft Identity Verification Root 2020, used by Azure Artifact Signing, and Microsoft Code Signing PCA 2024). A third-party report (issue #260, Certum code-signing certificate) says a public Authenticode chain passes `security verify-cert -p codeSign` on macOS. Not tested: Windows, and ShapeDiver's real chain.

| Option | Verifies on macOS | Verifies on Windows | What the user sees | Effort and risks |
|---|---|---|---|---|
| **(a) One bundle, Windows certificate "ShapeDiver GmbH"** | Expected yes if the certificate chains to a DigiCert root that macOS carries (Trusted Root G4 for current DigiCert code-signing certificates) and has the code-signing EKU. To check with the public chain, see "Checks for the owner". | Yes (it is the certificate already used with `dotnet nuget sign`; the Windows check also asks the code-signing OID and online revocation). | Nothing today (section 1); later, publisher "ShapeDiver GmbH" and "signed". | Own signer; key custody decides the effort (section 4). One file, one signature, one URL. |
| **(b) One bundle, Apple Developer ID Application** | Yes (tested with a public Developer ID chain). | Doubtful: Windows must trust Apple Root CA for code signing and build the chain with online revocation. Not testable here. | Nothing today. | Apple describes Developer ID as the certificate for signing Mac apps, plug-ins and installer packages for Gatekeeper; I found no statement allowing use for other file types and no statement forbidding it. The Developer Program License Agreement text must be read by ShapeDiver's legal owner. Not recommended: the weaker fit and the unclear terms buy nothing over (a). |
| **(c) Two bundles**, `compatibility.platforms: ["darwin"]` signed with the Apple certificate and `["win32"]` with the Windows certificate | Yes (b). | Yes (a). | Two downloads; the user picks the right one. | The server is plain JavaScript, so both files hold the same code; two bundles exist only to satisfy two trust stores. Doubles release assets, README text and the install matrix, and still needs the own signer. Use only if (a) fails the macOS check. |
| **(d1) Windows certificate via a cross-signed or Microsoft chain** (Azure Artifact Signing) | Not with a plain chain: Microsoft's roots are not in the macOS store. Microsoft's repository lists the Identity Verification Root 2020 as cross-signed by DigiCert Global Root G3, which macOS has, but the verifier passes only the embedded certificates, so the cross certificate would have to be embedded. | Yes. | Same. | Not an option for the existing certificate; only a way to avoid a token if ShapeDiver moves to Azure. Untested. |
| **(d2) No certificate signature; build attestation and checksums** | Not applicable. | Not applicable. | Nothing in Desktop; `gh attestation verify` for technical users. | Small: one workflow step (`actions/attest-build-provenance`, to be checked against the pinned-action rule). Shows where the file was built, not who the publisher is. Does not satisfy an administrator's "signed" policy. |
| **(d3) Timestamped signature** | – | – | – | Neither Desktop's check nor the CLI's uses a time stamp, so a bundle stops verifying when the certificate expires (code-signing certificates are short-lived, reportedly 460 days at most from March 2026; to check with the issuer). Every option above needs a re-sign step per certificate renewal. |

Only one signature fits in one bundle (section 2), which is why (a) or (c) and not "sign with both".

## 4. Hardware tokens and cloud HSMs

- **`mcpb sign` cannot use them.** It reads `--cert` and `--key` PEM files and signs in-process with `node-forge`. No PKCS#11, no store, no external signer. Anthropic's reply to the request ([#71](https://github.com/modelcontextprotocol/mcpb/issues/71), 2026-03-13) lists PKCS#11 or an `--external-signer` flag as the two possible fixes and keeps it open; nothing was released.
- **Minimal custom signer.** Everything a signer has to produce is: (1) the zip with the EOCD comment length set to the size of the block, (2) a detached CMS/PKCS#7 `SignedData` over those bytes with SHA-256, the leaf and the intermediates embedded, (3) the block `MCPB_SIG_V1 | uint32le length | DER | MCPB_SIG_END`. The block size is known after one trial signing, because an RSA signature and a fixed-length signing time have a stable size; the prototype signs twice for that. The appendix has a 40-line Node script around `openssl cms -sign` (tested with a PEM key: strict zip read passes, `openssl cms -verify` passes, and a one-byte change fails). Because the key is passed to `openssl` as a name, not read by our code, the same script works with whatever `openssl` can reach:
  - **PKCS#11** (USB token, HSM): `-inkey 'pkcs11:…'` with the pkcs11 provider or engine; for DigiCert KeyLocker, DigiCert documents a Linux PKCS#11 library (`smpkcs11.so`) and a GitHub Actions setup ([DigiCert docs](https://docs.digicert.com/en/digicert-keylocker/ci-cd-integrations-and-deployment-pipelines/scripts/github/scripts-for-signing-using-pkcs11-library-on-github.html)). Whether the existing certificate is in KeyLocker is a question for IT. Not tested here.
  - **Windows certificate store** (token with a minidriver, KSP): `openssl` is awkward there; .NET `SignedCms` with a detached `CmsSigner` can produce the same DER from a `X509Certificate2` whose key is in CNG. That needs a Windows runner or the owner's machine. Not tested.
  - **Cloud signing services** that sign a digest: build the CMS structure around the returned signature; more work, only if the key cannot be reached through PKCS#11.
- **Precedent.** Microsoft's Azure MCP Server signs its `.mcpb` files with a service that returns a detached PKCS#7 (ESRP), then a script appends it in the same block format after pre-setting the zip comment length to 16384 bytes and padding the block ([Apply-McpbSignatures.ps1](https://raw.githubusercontent.com/microsoft/mcp/a1a6747cfed0b7117aeb7fcadc5776a5b735f42e/eng/scripts/Apply-McpbSignatures.ps1), [Stage-McpbForSigning.ps1](https://raw.githubusercontent.com/microsoft/mcp/a1a6747cfed0b7117aeb7fcadc5776a5b735f42e/eng/scripts/Stage-McpbForSigning.ps1)); a .NET port of the CLI exists (`Mcpb.Cli` on NuGet, per [#194](https://github.com/modelcontextprotocol/mcpb/issues/194)); another publisher documents an `openssl cms` plus PKCS#11 script for a Certum key in a cloud HSM ([#260](https://github.com/modelcontextprotocol/mcpb/issues/260), comment of 2026-07-03). All sign the bytes before the block, as the prototype does.
- **A physical USB token cannot sit in a GitHub-hosted runner.** It needs a self-hosted runner next to the token, a signing step the owner runs by hand, or a cloud-hosted key (KeyLocker, Azure, a cloud HSM). Which of these ShapeDiver has is the first question for IT.
- **Open risk:** Anthropic may fix the verifier with a different definition of the signed bytes (the three open PRs differ). A bundle signed now may then verify as "unsigned" and need a new signature; this is one more reason not to depend on it for M1.

## 5. The release workflow

`release.yml` today: build → rebuild → sign (environment `release`, ubuntu, locked CLI, secrets `MCPB_SIGNING_CERT` and `MCPB_SIGNING_KEY` as PEM) → publish (no npm). Changes for each way forward:

**Needed in every case**
- The `sign` job must not run `mcpb sign` or `mcpb verify` (section 2). If no signing is done in M1, the job is not needed and the candidate goes straight to `publish`; the SHA-256 file stays, the release notes say "unsigned bundle, SHA-256 and attestation", and the README says the same (the Claude delta calls it a "signed `.mcpb`" and the main plan lists "signed `.mcpb`" under Supply chain; both need a decision note, see below).
- A signed bundle differs on every run (signing time inside the signature), so the publish job's retry rule "release already has this `.mcpb`, `cmp` it" fails after a rerun of the whole workflow. Retries must reuse the `release-signed` artifact (kept 30 days) or compare the unsigned candidate's bytes (the signed bytes before the block).
- Signing code is security-relevant: the plan's rule that signing steps are written or reviewed line by line by the main model applies to the new script, and the script lives in its own file in the `sign` job's sparse checkout (like `packaging/mcpb-cli/`), not in the repository's general tools.

**If the key is a PEM file** (exportable software key; not a publicly trusted code-signing key since June 2023 unless IT confirms it is one): the current secrets work, the job runs the prototype instead of the CLI on `ubuntu-latest`, and the check is `openssl cms -verify -inform DER -content <bytes before the block> -CAfile <DigiCert roots> -purpose any` plus a check that the leaf has the code-signing EKU (OpenSSL 3.0 has no code-signing purpose, #307). No macOS or Windows runner needed. This is the unlikely case.

**If the key is in a cloud HSM or KeyLocker** (PKCS#11 reachable from Linux): same job, plus the vendor's client and the secrets the vendor needs (an API token and a client certificate for KeyLocker) in the `release` environment instead of `MCPB_SIGNING_KEY`; `MCPB_SIGNING_CERT` becomes the public chain. Still Linux.

**If the key is on a physical token or only in the Windows store:** a Windows self-hosted runner (or the owner's machine) with `.NET SignedCms` or `openssl` plus the token's PKCS#11 module. The `release` environment's approval protects it, but a self-hosted runner must be ephemeral and used only by this job (a long-lived runner with a token is a lasting exposure). Alternative: the owner signs the bundle locally with the prototype after `build` and uploads only the signature bundle as a workflow input or release asset; `publish` then checks it with `openssl cms -verify`.

**For macOS only** there is no step needed with option (a): the chain is checked where the user runs it. Option (c) needs a second signing step with the Apple certificate; Apple's certificate normally comes as a `.p12` file from Keychain Access, so it would be a PEM-convertible secret (no HSM) and can run on Linux; the user-visible gain does not justify it.

## 6. Recommendation for D11

Facts that decide it: no user can see a signature today; Desktop cannot recognise one; the CLI cannot make an installable one; the key is probably in a token or HSM; there has been no `mcpb` release since December 2025 and the three verifier fixes are unmerged.

1. **M1 (now): publish the `.mcpb` unsigned by certificate**, with the SHA-256 sums and a GitHub build attestation (D11 resolved as "no certificate signature in M1"). Remove the `sign` job from the first release or keep it behind a condition so it is skipped when no certificate secrets exist. Update the README, the Claude delta (section 3: "Download for Claude Desktop") and the main plan's Supply chain bullet from "signed `.mcpb`" to "checksummed, attested `.mcpb`; certificate signature when Anthropic's verifier works". This needs the owner's decision, because the plan promised a signed bundle.
2. **Prepare, do not depend:** keep the prototype signer in a work package after M1 (review it, add tests: round trip with `openssl cms -verify`, tamper test, strict zip test) so signing can be switched on when two conditions hold: (i) the owner has the certificate answers below and the Desktop checks below show that a prototype-signed bundle installs on both OSes, and (ii) one of: an enterprise customer needs `isDesktopExtensionSignatureRequired`, or Anthropic ships a working verifier (watch #260, #305, the PRs and the Desktop release notes; recheck the installed app's `app.asar` for the stub string).
3. **Identity when it happens:** option **(a)**, the Windows certificate, one bundle, because it needs one signature, one asset and one URL, and the macOS trust is expected from the DigiCert roots. Decide (a) versus (c) with the macOS chain test below, not before. Do not use the Apple certificate on Windows files (b) without a legal reading.
4. **Not recommended:** waiting for `mcpb` 2.1.3 (no sign of a release), a self-signed certificate (counts as unsigned and teaches users nothing), signing with a key exported into a GitHub secret from a token (not possible for publicly trusted keys and against the vendor's rules).

If the owner prefers a signed bundle in M1 anyway: the smallest honest version is (a) with the prototype, signed by hand by whoever holds the token, with the release page saying the signature is for administrators and Desktop shows no publisher yet.

## 7. Checks for the owner

All files below were left on the owner's machine in the research session's notes folder, `mcpb-signing-test-bundles/` (not in the repository; `SHA256SUMS` lists them). They were built from `plugins/shapediver` of this branch (version 0.1.1). Their keys are throwaway and are not kept; the signer is `NOT SHAPEDIVER` in the certificate subject. Install them only in a test profile or a spare machine, and remove them afterwards. Desktop logs: macOS `~/Library/Logs/Claude/main.log`; on Windows look under `%APPDATA%\Claude\logs\` (not verified).

| File | What it is | Expected in Desktop (macOS and Windows) |
|---|---|---|
| `unsigned.mcpb` | Packed by `npm run mcpb:pack`, unsigned. | Preview and install work; log `Installing unsigned extension from …`. Baseline. |
| `cli212.mcpb` | Signed by `mcpb sign` 2.1.2, throwaway CA and leaf. | Preview fails with "Invalid comment length" (reported in #194, #278; reproduced with `yauzl` here). If it installs, the zip reader is more lenient than reported and this file's trouble is only the verifier. |
| `ext.mcpb` | Signed by the prototype signer (CA-issued leaf, `ca.pem` is the throwaway root). | Preview and install work; log still says `unsigned` (verifier stub, and the root is not trusted). This is the file that matters: it shows a prototype-signed bundle installs on both OSes. |
| `ext-selfsigned.mcpb` | Prototype signer, self-signed code-signing certificate. | Same as `ext.mcpb`. |

Checks, in order:

1. Install `unsigned.mcpb`, then `ext.mcpb` and `ext-selfsigned.mcpb`, on macOS and Windows. Record: installs or not, any dialog text about signature or publisher, the two log lines.
2. Install `cli212.mcpb` on one OS; expect the failure above.
3. Optional, on a test machine only: set `isDesktopExtensionSignatureRequired` to `true` (profile or registry, see the admin page) and try `ext.mcpb` again. Expected from the code: refused with "This extension isn't signed…". If it installs, the verifier in that Desktop build works, and the trust of the signer then matters; add the throwaway root only on that machine (`security add-trusted-cert` on macOS, or import `ca.pem` into the Windows Trusted Root store) and try again. Remove it afterwards. Report the result in this file's section 1.
4. **Chain test for option (a), no key needed.** Export only the *public* certificate chain of "ShapeDiver GmbH" (leaf and issuing CA, from a signed NuGet package or the certificate manager, never the key). On the Mac: `security verify-cert -c leaf.pem -c issuing-ca.pem -p codeSign` (add `-R offline` to skip revocation); success means macOS trusts that chain for code signing. On Windows, run the PowerShell block that `sign.js` uses (it builds the chain with the code-signing OID and online revocation, entire chain). Both must pass for option (a).
5. Same for the Apple "Developer ID Application" public chain on Windows if option (b) is still wanted.
6. Watch for an Anthropic fix: search the installed `app.asar` for the string `PKCS#7 signature verification not yet implemented`; when it is gone, or the mcpb PRs are merged and released, repeat steps 1 and 3 with a freshly signed bundle.

## 8. Questions for IT (and the owner)

About the Windows certificate "ShapeDiver GmbH":
1. Who issued it (DigiCert, through a reseller, which product: Standard/OV or EV code signing; which intermediate and root)? Please send the public chain files, not the key.
2. When does it expire, and when is it renewed? (Short validity means a re-sign per release or a signed-bundle policy that tolerates expiry; section 3, row d3.)
3. Where does its key live: hardware token (which model, who has it), DigiCert KeyLocker or another cloud HSM, Azure, the Windows store? Is any copy exportable? (Decides section 5.)
4. How does the NuGet pipeline sign today: on a developer machine, a self-hosted runner, a cloud service? Could the `release` environment use the same service, and are signing operations rate-limited or billed per signature?
5. May the certificate sign files other than NuGet packages and Windows binaries (the issuer's subscriber agreement; usually yes for "code signing")? Who approves the extra use?
6. Is a time-stamp service (DigiCert) included, and should releases carry time stamps for later use?

About the Apple certificate:
7. Who owns the "Developer ID Application" certificate, is its key a `.p12` that can go into a protected secret, and does legal want to read the Apple Developer Program License Agreement for use on non-Mac files? (Only if option (b) or (c) is still on the table.)

About the process:
8. Who holds the `release` environment's approval and the signing authority, and is a manual signing step acceptable for the first signed release?
9. Do any customers use `isDesktopExtensionSignatureRequired` or an allowlist that expects signed bundles? (If yes, the priority of step 2 in the recommendation changes.)

## Sources

- `modelcontextprotocol/mcpb` (formerly `anthropics/dxt`): [README](https://github.com/modelcontextprotocol/mcpb/blob/main/README.md), [CLI.md](https://github.com/modelcontextprotocol/mcpb/blob/main/CLI.md), [`src/node/sign.ts`](https://github.com/modelcontextprotocol/mcpb/blob/main/src/node/sign.ts); issues [#71 private key PEM and tokens](https://github.com/modelcontextprotocol/mcpb/issues/71), [#194 Desktop cannot install signed extensions](https://github.com/modelcontextprotocol/mcpb/issues/194), [#260](https://github.com/modelcontextprotocol/mcpb/issues/260), [#276](https://github.com/modelcontextprotocol/mcpb/issues/276), [#277](https://github.com/modelcontextprotocol/mcpb/issues/277) (verification stub), [#278 EOCD](https://github.com/modelcontextprotocol/mcpb/issues/278), [#305 signature-required policy](https://github.com/modelcontextprotocol/mcpb/issues/305), [#307 OpenSSL purpose](https://github.com/modelcontextprotocol/mcpb/issues/307); PRs [#195](https://github.com/modelcontextprotocol/mcpb/pull/195), [#204](https://github.com/modelcontextprotocol/mcpb/pull/204), [#255](https://github.com/modelcontextprotocol/mcpb/pull/255), [#286](https://github.com/modelcontextprotocol/mcpb/pull/286). npm shows 2.1.2 (2025-12-04) as the latest release.
- Claude docs: [Manage desktop extensions for your organization](https://claude.com/docs/connectors/custom/desktop-extensions-admin.md), [Claude Desktop extensions and managed configuration](https://claude.com/docs/third-party/claude-desktop/extensions.md), [Build with MCPB](https://claude.com/docs/connectors/building/mcpb.md), [Submit your plugin](https://claude.com/docs/plugins/submit.md), [Install a local connector](https://claude.com/docs/connectors/custom/desktop-extensions.md), support article [Desktop extension allowlist](https://support.claude.com/en/articles/12592343-enabling-and-using-the-desktop-extension-allowlist).
- Local reads: installed Claude Desktop 7.37095.0 (`app.asar`, read only, strings and code excerpts of the verifier); `packaging/mcpb-cli/node_modules/@anthropic-ai/mcpb` 2.1.2 and `node-forge` 1.4.4 `lib/pkcs7.js` (`verify` throws).
- Prior art: Microsoft [Apply-McpbSignatures.ps1](https://raw.githubusercontent.com/microsoft/mcp/a1a6747cfed0b7117aeb7fcadc5776a5b735f42e/eng/scripts/Apply-McpbSignatures.ps1) and [Stage-McpbForSigning.ps1](https://raw.githubusercontent.com/microsoft/mcp/a1a6747cfed0b7117aeb7fcadc5776a5b735f42e/eng/scripts/Stage-McpbForSigning.ps1).
- Certificates and trust: [Apple's list of available root certificates](https://support.apple.com/en-ie/121728) (checked locally with `security find-certificate`), [Microsoft PKI repository](https://microsoft.com/pkiops/docs/repository.htm) (Identity Verification Root 2020 cross-signed by DigiCert Global Root G3), [DigiCert KeyLocker, signing with the PKCS#11 library on GitHub](https://docs.digicert.com/en/digicert-keylocker/ci-cd-integrations-and-deployment-pipelines/scripts/github/scripts-for-signing-using-pkcs11-library-on-github.html), Apple on [Developer ID certificates](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/).

Not confirmed from a source: the Windows check on a real chain; whether Apple Root CA is trusted for code signing on Windows; DigiCert's current maximum validity and key-custody rules for ShapeDiver's product; Apple's licence wording on non-Mac files.

## Appendix: prototype signer (tested with PEM keys)

Not part of the repository; a copy is next to the test bundles as `sign-external.mjs`. It needs `node` and `openssl`; the key argument can be a PKCS#11 URI if `openssl` is set up for it (extra arguments go to `openssl cms`, for example `-provider pkcs11 -provider default`). Usage: `node sign-external.mjs in.mcpb out.mcpb leaf.pem key-or-uri chain.pem`. It refuses an input that already has a comment or a block.

```js
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [, , inp, out, cert, key, chain, ...extra] = process.argv;
const HEADER = Buffer.from("MCPB_SIG_V1"), FOOTER = Buffer.from("MCPB_SIG_END");
const zip = readFileSync(inp);
const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
if (eocd < 0 || zip.readUInt16LE(eocd + 20) !== 0 || eocd + 22 !== zip.length) throw new Error("input must be an unsigned zip without comment");
const dir = mkdtempSync(join(tmpdir(), "mcpbsig-"));

function cms(content) {
  const c = join(dir, "content.bin"), s = join(dir, "sig.der");
  writeFileSync(c, content);
  execFileSync("openssl", ["cms", "-sign", "-binary", "-in", c, "-signer", cert, "-inkey", key, "-certfile", chain,
    "-md", "sha256", "-nosmimecap", "-outform", "DER", "-out", s, ...extra]);
  return readFileSync(s);
}
function block(der) {
  const len = Buffer.alloc(4); len.writeUInt32LE(der.length);
  return Buffer.concat([HEADER, len, der, FOOTER]);
}
function withComment(n) { const z = Buffer.from(zip); z.writeUInt16LE(n, eocd + 20); return z; }

// pass 1 measures the block; pass 2 signs the bytes that carry the final comment length
let n = block(cms(withComment(0))).length;
let signed = withComment(n), der = cms(signed), b = block(der);
if (b.length !== n) { n = b.length; signed = withComment(n); der = cms(signed); b = block(der); }
if (b.length !== n) throw new Error("signature length is not stable");
writeFileSync(out, Buffer.concat([signed, b]));
```

Open points of the prototype: no RFC 3161 time stamp; the temp directory holds the unsigned content (fine in a runner, not on a shared machine); with an HSM the two passes mean two signing operations (a PIN prompt twice, or two API calls); a production version must also fail on an unusable key, verify its own output and have the tests listed in the recommendation.
