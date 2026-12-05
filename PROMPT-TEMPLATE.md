# Recommended beehiiv Agent prompt (brand only)

Updated 5 Dec 2026 from the live beehiiv MCP schemas, read-only, on Ryan's test publication (advanced builder site). Replaces the earlier help-doc version: the website theme does have an accent slot (`secondary_color`).

## What the MCP writes

| Target | Tool | Keys that matter | Lands as |
| --- | --- | --- | --- |
| Website theme | `save_site_theme` (`theme_data`, partial) | `background_color`, `text_on_background_color`, `primary_color`, `text_on_primary_color`, `secondary_color` (accent), `text_on_secondary_color`, `border_color`, `border_radius` ("6px"), `border_style` (round/square/circle), `header_font`, `body_font`, `button_font` | Draft on website/code sites. On advanced sites it carries into draft pages and globals, with an undo snapshot |
| Email look | `save_post_template_theme` (one template) or `save_post_theme` (one post) | `paragraph_font_family`, `paragraph_color`, `h1..h6_font_family`, `h1..h6_font_color`, `inline_link_color`, `button_background_color`, `button_text_color`, `button_border_radius`, `background_color`, `content_background_color`, `footer_*` | No MCP tool writes the publication-wide default post theme |
| Email footer copy | `save_post_footer` | HTML body, `active` | Publication-wide |
| Logo and favicon | `save_publication_settings` > `general_info.logo_url` | public image URL | Live |
| Brand memory for beehiiv's Agent | `save_skill` | markdown up to 10,000 chars, private or workspace | Loaded by beehiiv's Agent when relevant |
| Pages in the brand | `derive_brand_spec` then `build_site_page` | brand spec from the theme | Draft |

Email fonts on the test publication are Inter and Instrument Sans, so web fonts are accepted in post themes. Email clients still fall back, so name a fallback.

## Template (paste into the beehiiv Agent)

```
Restyle my publication to match my brand. Values measured from my current site ({source}) on {date}.

Website theme (save_site_theme):
background_color {background}
text_on_background_color {text}
primary_color {primary}
text_on_primary_color {text_on_primary}
secondary_color {accent or primary}
border_color {border}
border_radius {radius}px
header_font {heading_font}
body_font {body_font}
button_font {button_font}

Email (a post template I'll use from now on):
paragraph_font_family {body_font}, paragraph_color {text}
h1 to h6 font family {heading_font}, color {text}
inline_link_color {link}
button_background_color {primary}, button_text_color {text_on_primary}, button_border_radius {radius}
background_color {background}

Show me current versus proposed before saving, and don't publish anything.
{only if needed} {font} is licensed and may not be in beehiiv. Use {substitute} unless I upload it.
{only if needed} Text on primary is {ratio}:1, below WCAG AA. Keep it, but flag it.
```

Brand only. No voice section (Ryan's call).
