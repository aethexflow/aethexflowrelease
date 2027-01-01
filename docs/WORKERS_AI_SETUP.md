# Chat and AI Studio: Cloudflare setup

Chat and the text and development modes of AI Studio use this Worker's Workers AI binding. Configure `AI` as a Workers AI binding and set the `WORKERS_AI_MODEL` Worker variable to the model ID you choose in Cloudflare. The repository does not select a model. The configured model must support chat messages; project generation also requires JSON mode support. Model availability, model capabilities, and usage are controlled by Cloudflare.

Set the Worker variable in the same deployment configuration used by Wrangler, or configure Wrangler to retain dashboard variables. `wrangler.toml` already declares the `AI` binding. Deploy after configuration. The GitHub Actions deploy requires the Cloudflare API token and account ID in the repository's Actions configuration.

This route accepts text and text-extracted attachments. Native image, audio, video, and PDF inputs need a separately configured compatible media or extraction workflow; the chat route returns an error instead of claiming they were analyzed. Image and video generation retain their existing separate media configuration.
