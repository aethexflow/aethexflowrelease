# AethexFlow AI Studio 5.1

## Production configuration

The two Hydrogen routes are independent:

- Cloudflare Workers AI binding: google/gemini-4-hydrogen
- Direct Google AI Studio Gemini API: gemini-4-hydrogen

The owner can change IDs and enable switches from Owner Control (D1 settings), without redeploying. Worker variables provide defaults. Provider credentials must only be installed as Worker secrets. Never put credentials in source, frontend env, D1, or user settings.

For Google AI Studio:
    npx wrangler secret put GEMINI_API_KEY

For Workers AI, enable the AI binding on the new Worker. The default wrangler.toml already declares it. Model entitlement, geography, quota and billing are account-dependent.

Configure private R2 with build.py --deploy --db-id UUID --r2-bucket BUCKET (create the bucket first). Do NOT enable a public R2 domain for private-media, private-packets, or private files.

Owner D1 controls:
    providers.hydrogen_cf.model
    providers.hydrogen_google.model
    providers.image.model
    providers.video.model
    providers.hydrogen_cf.enabled
    providers.hydrogen_google.enabled
    providers.image.enabled
    providers.video.enabled

Model values are IDs; enable settings are JSON booleans. This configuration supports compatible models on each existing transport. Other video provider APIs are not interchangeable with Google's API; implement another adapter if choosing another service.

## Capabilities

- Chat: local Aethi is the default; choose either Hydrogen transport explicitly. Native multimodal prompts, images, audio, video, PDFs and supported documents; ZIP content is extracted locally. Thinking, temperature, max output tokens, JSON response, Search, URL context, Maps, and cloud code tools when supported by the model. JSON output and tool options are mutually exclusive in this release for compatibility. Sources/usage persist in D1 alongside recent chat.
- Prompt lab: system instruction, editable tuning settings, save a browser-local tuning preset, attachments, results, sources and usage.
- Development: request complete multi-file JSON project, inspect/edit individual file text, download project ZIP with setup instructions. Actual execution/build is local; results are not executed or certified by the website.
- Photo generation and editing: Nano Banana 3 (gemini-nano-banana-3), native Interactions API; text and image references, aspect ratio and 1K–8K settings.
- Video generation and editing: Gemini Omni 1.2 Flash (gemini-omni-1.2-flash), native Interactions API; text, photo/video references, 3–15 seconds, 360p/720p/1080p/4k, 16:9 or 9:16. Long media submission waits for provider; URI-based results are polled and saved to private R2. Existing Veo preview has been retired. Model settings only work when the selected model supports them.
- Local task plans: both Hydrogen routes can draft a validated plan for local execution; Aethi continues to enforce local permissions, workspace boundaries and native action allowlists.
- Owner: configured status, real manual test of selected Hydrogen connection and live Google model discovery.

## Data and cost

Cloud invocation is explicit. Google processes cloud inputs; Interactions API stores media requests and provider media according to provider retention. D1 keeps media prompts, metadata and private R2 files until the user deletes the job. Deleting a completed/failed job attempts to delete its Google interaction and private output. Provider retention/billing are independent of AethexFlow. A long interrupted submission can remain in provider logs; inspect provider logs before retrying. No provider key is exposed to browser. Session and account ownership are enforced for each job and download.

Owner may configure per-user and global media request rates (MEDIA_REQUESTS_PER_10MIN, MEDIA_GLOBAL_REQUESTS_PER_10MIN), and must configure Cloudflare and Google billing limits before opening registration. Inline inputs are constrained by request limits; browser chat still has the inherited four-attachment/6MB-per-file cap and ZIP excerpting, and media references use a combined 18MB base64 guard. Large uploads require a dedicated signed Files API upload flow. No claim of unlimited generation.

## Reference documentation

- https://developers.cloudflare.com/ai/models/
- https://aistudio.google.com/docs/models/gemini-4-hydrogen
- https://aistudio.google.com/docs/image-generation
- https://aistudio.google.com/docs/omni
- https://aistudio.google.com/docs/interactions-overview

## Release gate

Run python build.py on a machine with npm registry access, then deploy with the real D1 ID and existing private R2 bucket. Apply all three migrations. Register owner using private bootstrap secret. In AI Studio, verify both Hydrogen routes; generate a small image and a short video, refresh the job list, load/download results, check cross-account permission and delete a job. Test Aethi pairing, local response and local task execution. Do not advertise these models as working until your live account confirms results.
