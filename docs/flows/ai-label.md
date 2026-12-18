# AI label on Facebook and Instagram (owner approved 2026-12-18)

Why: AI-made content posted without Meta's AI label gets its reach cut. Meta's parameter is `is_ai_generated`
(Facebook Reels finish step and Page `/videos`; Instagram `/media` container). It adds to v1-posting C11, which covers TikTok.

One switch in New post, off by default. With TikTok (direct post) picked it is TikTok's "AI-generated content" switch;
otherwise it is in Post Settings. It applies to every channel that can be labelled.

| # | Flow | Expected result |
|---|------|-----------------|
| A1 | Nothing switched on | No label is sent anywhere. |
| A2 | Facebook Reel (3–90 s), published or saved as a Facebook draft | Sent with the AI label. |
| A3 | Instagram Reel, either sign-in | Sent with the AI label. |
| A4 | Instagram photo or carousel | Sent with the AI label (on the post, not on each photo). |
| A5 | Facebook photo post (one or several) | New post and the server refuse: untick Facebook and post it there by hand with the label on. Meta's photo and feed publishing have no AI label field. |
| A6 | Scheduled, edited, retried | The label stays. |
| A7 | Such a Facebook post is already queued with the label on | Failed with the reason; nothing is sent. |
| A8 | The TikTok post in the same group is marked AI (also from the AI-app connector) | The other channels are labelled too. |
| A9 | Facebook video under 3 s, over 90 s or of unknown length (sent as a Page video) | Sent with the AI label. |

Threads: Rezekii sends no AI label; New post says so. TikTok "Send to TikTok Drafts": unchanged, the label is set in TikTok.

The AI-app connector takes `channels[].ai_generated` (like `tiktok.ai_generated`) or `settings.aigc`.

A9 note (2026-12-18): Meta's `/videos` reference doesn't list the parameter, but the live API validates it there (a non-boolean is refused).
