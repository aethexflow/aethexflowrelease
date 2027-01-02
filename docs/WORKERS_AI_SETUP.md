# Chat and AI Studio: Cloudflare setup

Chat and the text and development modes of AI Studio use this Worker's Workers AI binding. Configure `AI` as a Workers AI binding and set the `WORKERS_AI_MODEL` Worker variable to the model ID you choose in Cloudflare. The repository does not select a model. The configured model must support chat messages; project generation also requires JSON mode support. Model availability, model capabilities, and usage are controlled by Cloudflare.

Set the Worker variable in the same deployment configuration used by Wrangler, or configure Wrangler to retain dashboard variables. `wrangler.toml` already declares the `AI` binding. Deploy after configuration. The GitHub Actions deploy requires the Cloudflare API token and account ID in the repository's Actions configuration.

To enable website image analysis and audio transcription without Aethi, set `WORKERS_AI_VISION_MODEL` to a model accepting the Cloudflare vision `messages` plus `image` input, and `WORKERS_AI_STT_MODEL` to a transcription model accepting an `audio` byte array. Model capabilities vary, so select compatible models. Text translation and AI Digest use `WORKERS_AI_MODEL`. The website network monitor and webhook relay use `NETWORK_ALLOWED_ORIGINS`, a comma-separated list of owner-approved HTTPS origins.

Text and extracted image/audio content can be used in chat and Studio. Native PDF and video analysis still need a compatible extraction workflow; these inputs return an error instead of claiming analysis. Image and video generation retain their separate media configuration.
