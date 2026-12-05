# Recommended beehiiv Agent prompt (brand only)

Research 5 Dec 2026. Brand only, no voice section (Ryan's call).

## What beehiiv actually has

Website theme (Advanced builder > Settings > Themes > Edit Theme). Source: beehiiv help articles 29730433807767 and 39642263350935.
- Colors: Background, Text on background, Primary, Text on primary, Border
- Border radius: one slider (a single px value)
- Fonts: Heading, Body, Button (Google Fonts plus uploaded custom fonts)
- No Accent or Link slot. Web post link and text color live in the Post content block and inherit from the theme.
- MCP: `save_site_theme` saves to the draft site; nothing goes live until published.

Email (post theme, post template theme, footer). Source: help article 38837333313559 and beehiiv/agents brand-newsletter skill.
- Separate from the website theme. Fonts come from an email-safe set (Style > Basic > Typography), so Google or licensed web fonts need an email fallback.
- brand-newsletter asks for main, accent and link colours plus body font.
- MCP: `save_post_theme`, `save_post_template_theme`, `save_post_footer`. These are live settings, not drafts.

beehiiv's Agent cannot open outside URLs, so a logo URL in the prompt does nothing. The AI chat builder does accept screenshots.

## Template

```
Restyle my publication to match my brand. These values were measured from my current site ({source}) on {date}.

Website theme (save to the draft site, don't publish)
- Background: {background}
- Text on background: {text}
- Primary: {primary}
- Text on primary: {text_on_primary}
- Border: {border}
- Border radius: {radius_px}px
- Heading font: {heading_font}
- Body font: {body_font}
- Button font: {button_font}

Post theme, post template theme and footer (email)
- Main color: {primary}
- Accent color: {accent or primary}
- Link color: {link}
- Background: {background}
- Text: {text}
- Heading font: {heading_font}, or the closest email-safe font
- Body font: {body_font}, or the closest email-safe font

These email settings change future posts right away, so show me current versus proposed for each and wait for my OK before saving.

{only if needed} {font} is a licensed font that may not be in beehiiv. Use {substitute} unless I upload {font} as a custom font.
{only if needed} Text on primary is {ratio}:1, below WCAG AA. Keep it, but point it out.

I'll upload my logo myself. Tell me where.
```

About 25 lines. Every website line uses beehiiv's own slot name, so the Agent can map it one to one.
