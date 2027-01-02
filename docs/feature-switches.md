# Feature switches: intended staging and production states (MVP-T43)

Status: **proposed**, prepared 2026-12-09. Nothing here changes a switch. Generated from
`docs/feature-switches.json` by `node scripts/feature-switch-matrix.mjs doc --write`; edit the
JSON, never this page.

Production states read from /api/v1/app/features on 9 Dec 2026 (91 switches: 65 on, 14 off, 12 not set up), with the four switches outside MVP scope turned off and the registry rules applied (a switch whose requirement is off is off). Staging keeps the positions it had on 9 Dec 2026 (76 on, 12 off, 3 not set up): it is where work is tested, so the scope freeze does not turn anything off there. Not decided: the founder decides before any switch is changed.

208 switches. Intended staging: 81 on, 127 off.
Intended production: 65 on, 143 off.

Compare a live environment with this matrix (read-only):

```
node scripts/feature-switch-matrix.mjs check staging
node scripts/feature-switch-matrix.mjs check production --base https://<production API host>
```

A switch that is on but waits on something outside the code (a Tatva AI provider key, a rate
source) reads "not set up" live. The check counts it as on and lists it apart.

## Production changes the proposed scope asks for

| Switch | Title | Intended production | Why |
|---|---|---|---|
| `catalogue` | Product catalogue | off | Out of MVP scope per the 8 Dec scope review. Conflicts with the inventory, which lists F-44 Product catalogue browsing as Built and integrated (P2): founder to decide. |
| `product_search` | Product search | off | Off because it needs catalogue, which is off. |
| `product_matching` | Products matched to a design | off | Off because it needs catalogue, which is off. |
| `supplier_onboarding` | Supplier accounts | off | Supplier membership and portal are deferred beyond MVP (F-42, F-43). |
| `community` | Community posts | off | Member posts are not built (MVP-T2-4); out of MVP scope (F-13, P2). |
| `ai_workspace` | Tatva AI Redesign workspace | off | Tatva AI room designer workspace is blocked (F-24, P2) and out of MVP scope. |
| `ai_workspace_references` | Workspace reference pictures | off | Off because it needs ai_workspace, which is off. |
| `ai_workspace_edits` | Workspace change one part | off | Off because it needs ai_workspace, which is off. |
| `ai_workspace_chat` | Workspace chat | off | Off because it needs ai_workspace, which is off. |
| `ai_workspace_segmentation` | Workspace tap to select | off | Off because it needs ai_workspace_edits, which is off. |
| `ai_workspace_scene` | Workspace approximate room | off | Off because it needs ai_workspace, which is off. |
| `studio_workspace_v2` | Studio workspace tools | off | Off because it needs ai_workspace, which is off. |

A switch without a stored switch of its own (`own switch` no below) can only be turned off by a
staff override in the console, with a reason and an audit row (registry rule 3).

## Every switch

| Switch | Title | Area | Own switch | Staging | Production |
|---|---|---|---|---|---|
| `room_upload` | Room photo upload | Room photo and Tatva AI | no | on | on |
| `photo_analysis` | Room photo reading | Room photo and Tatva AI | yes | on | on |
| `ai_redesign` | Tatva AI room redesign | Room photo and Tatva AI | yes | on | on |
| `redesign_variations` | Several redesign versions | Room photo and Tatva AI | no | on | on |
| `catalogue` | Product catalogue | Products | yes | on | off |
| `product_search` | Product search | Products | no | on | off |
| `product_matching` | Products matched to a design | Products | no | on | off |
| `inspiration_feed` | Ideas feed | Ideas and boards | yes | on | on |
| `collections` | Boards | Ideas and boards | yes | on | on |
| `design_canvas` | Room designer | Room design | yes | on | on |
| `editor_2d` | 2D room editor | Room design | yes | on | on |
| `editor_3d` | Web 3D editor | House plans | yes | off | off |
| `furniture_placement` | Placing furniture | Room design | no | on | on |
| `material_editing` | Changing materials | Room design | no | on | on |
| `vastu` | Vastu checks | House plans | no | on | on |
| `cost_estimation` | Cost estimate | House plans | no | on | on |
| `plan_generation` | House plans | House plans | yes | on | on |
| `design_exports` | Exports | Room design | yes | on | on |
| `sharing` | Sharing | Ideas and boards | no | on | on |
| `supplier_onboarding` | Supplier accounts | Products | no | on | off |
| `professional_workflows` | Professional Tatva AI drafts | People and projects | yes | on | on |
| `project_management` | Project record | People and projects | yes | on | on |
| `web_sign_in` | Web sign-in | Web | yes | on | on |
| `ai` | Tatva AI area | Tatva AI helpers | yes | on | on |
| `design_brief` | Brief from words | Tatva AI helpers | yes | on | on |
| `moodboard` | Tatva AI moodboard | Tatva AI helpers | yes | on | on |
| `design_assistant` | Design assistant | Tatva AI helpers | yes | on | on |
| `plan_ai` | Plan Tatva AI helpers | Tatva AI helpers | yes | on | on |
| `plan_generator_v2` | Plan generator version 2 | House plans | yes | on | on |
| `canvas_prefs` | Ideas preferences | Ideas and boards | yes | on | on |
| `licensed_content` | Licensed outside content | Ideas and boards | yes | off | on |
| `studio` | Design Studio browse | Design Studio | yes | on | on |
| `studio_foryou` | For you feed | Design Studio | yes | on | on |
| `studio_web` | Design Studio on the web | Design Studio | yes | on | on |
| `studio_facets` | Design Studio filters | Design Studio | yes | on | on |
| `community` | Community posts | Design Studio | yes | on | off |
| `portfolio_pairing` | Before and after pairs in portfolios | People and projects | yes | on | on |
| `plan_app_viewer` | Home plans in the phone app | House plans | yes | off | on |
| `spatial_index` | Spatial Intelligence index | House plans | yes | on | on |
| `spatial_capture` | Plan upload and confirm | House plans | yes | on | on |
| `spatial_findings` | Findings on the plan | House plans | yes | on | on |
| `spatial_recommendations` | Recommendations and rescore | House plans | yes | on | on |
| `spatial_report` | Spatial Snapshot report | House plans | yes | on | on |
| `spatial_simulation` | Sun-path and heatmaps | House plans | yes | on | on |
| `spatial_ai` | Spatial Tatva AI explanations | House plans | yes | on | on |
| `ai_workspace` | Tatva AI Redesign workspace | Room photo and Tatva AI | no | on | off |
| `ai_workspace_references` | Workspace reference pictures | Room photo and Tatva AI | no | on | off |
| `ai_workspace_edits` | Workspace change one part | Room photo and Tatva AI | no | on | off |
| `ai_workspace_chat` | Workspace chat | Room photo and Tatva AI | no | on | off |
| `ai_workspace_segmentation` | Workspace tap to select | Room photo and Tatva AI | no | on | off |
| `ai_workspace_scene` | Workspace approximate room | Room photo and Tatva AI | no | on | off |
| `ai_project_chat` | Project-aware chat | Room photo and Tatva AI | yes | on | off |
| `design_spec` | Design specification | Room photo and Tatva AI | yes | on | off |
| `furniture_spec` | Furniture spec | Room photo and Tatva AI | yes | on | off |
| `validation_records` | Engineering checks | Room photo and Tatva AI | yes | on | off |
| `spatial_plan` | Plan a room from its sizes | Room photo and Tatva AI | yes | on | off |
| `dataset_signals` | Revision reasons and preference pairs | Room photo and Tatva AI | yes | off | off |
| `studio_ux` | Studio layout | Room photo and Tatva AI | yes | on | off |
| `dark_theme` | Dark theme on the web | Web | yes | off | on |
| `web_member_shell` | Member area on the web | Web | yes | off | on |
| `site_editorial` | Editorial website | Web | yes | on | on |
| `design_collections` | Design collections | Web | yes | on | on |
| `design_collections_admin` | Collections console | Web | yes | on | on |
| `design_collections_app` | Collections in the app | Web | yes | on | on |
| `project_spine` | Projects and library | Web | yes | on | on |
| `image_edit` | Change one part of a picture | Room photo and Tatva AI | yes | off | on |
| `image_generate` | New picture from words | Room photo and Tatva AI | yes | off | on |
| `image_outpaint` | Extend a picture | Room photo and Tatva AI | yes | off | on |
| `image_enhance` | Improve a picture | Room photo and Tatva AI | yes | off | on |
| `image_upscale` | Enlarge a picture | Room photo and Tatva AI | yes | off | on |
| `studio_workspace_v2` | Studio workspace tools | Room photo and Tatva AI | yes | on | off |
| `canvas_web` | Creative Canvas | Web | yes | on | on |
| `canvas_interior_tools` | Canvas interior tools | Web | yes | on | on |
| `canvas_export` | Canvas export | Web | yes | on | on |
| `canvas_comments` | Canvas comments | Web | yes | on | on |
| `canvas_sharing` | Canvas sharing and versions | Web | yes | on | on |
| `canvas_realtime` | Canvas live editing | Web | yes | on | on |
| `canvas_phone` | Canvas on the phone | Ideas and boards | yes | on | on |
| `plan_input` | Plans from drawings | House plans | yes | on | on |
| `plan_tape_measure` | Plan wall lengths | House plans | yes | on | on |
| `plan_ceilings` | Plan ceilings and sun in 3D | House plans | yes | on | on |
| `plan_specification` | Plan exact product specification | House plans | yes | on | off |
| `plan_modules` | Plan modular kitchen cabinets | House plans | yes | on | off |
| `plan_panels` | Plan wall panels | House plans | yes | on | off |
| `estimate_fill_from_plan` | Estimate fill from plan | House plans | yes | on | off |
| `plan_saved_cameras` | Plan saved 3D views | House plans | yes | on | on |
| `plan_export_ifc` | Plan IFC4 export | House plans | yes | on | on |
| `plan_export_boq_xlsx` | Plan BOQ spreadsheet | House plans | yes | on | on |
| `credits` | Credits for Tatva AI runs | Room photo and Tatva AI | yes | off | off |
| `admin_job_failures` | Failed background jobs in the console | Web | yes | on | on |
| `board_brief` | Board to brief | Web | yes | on | off |
| `part_model` | Furniture part model | House plans | yes | on | off |
| `part_model_ai` | Tatva AI furniture part proposals | House plans | yes | off | off |
| `enquiry_project_share` | Share a project with an enquiry | People and projects | yes | off | off |
| `portfolio_consent` | Portfolio permission from a client | People and projects | yes | off | off |
| `ahs_photo_tools` | Tatva AI photo tools | Room photo and Tatva AI | yes | off | off |
| `plan_app_furniture` | Furniture in the phone plan editor | House plans | yes | off | off |
| `plan_picture_from_view` | Picture from a 3D view | Tatva AI helpers | yes | off | off |
| `phone_plan_edit` | Plan editing on the phone | House plans | yes | off | off |
| `phone_3d` | Phone 3D plan viewer | House plans | yes | off | off |
| `plan_app_review` | Plan review on the phone | House plans | yes | off | off |
| `plan_site_visit` | Site visits and site capture | House plans | yes | off | off |
| `smc_canvas_edit` | Crop, flip and paste on the canvas |  | yes | off | off |
| `smc_board_sections` | Sections in a board | Ideas and boards | yes | off | off |
| `smc_board_discovery` | Ideas and professionals for a board | Ideas and boards | yes | off | off |
| `smc_templates` | Board templates and page sizes | Ideas and boards | yes | off | off |
| `smc_phone_boards` | Boards and canvases on the phone | Ideas and boards | yes | off | off |
| `smc_canvas_polish` | Creative Canvas polish | Ideas and boards | yes | off | off |
| `smc_journey` | Home journey | People and projects | yes | off | off |
| `smc_design_layer` | Studio and community design layer | Ideas and boards | yes | off | off |
| `smc_nav_v3` | Navigation with Community and Create | Web | yes | off | off |
| `smc_board_check` | Check this board | Ideas and boards | yes | off | off |
| `smc_accessibility_settings` | Accessibility settings | People and projects | yes | off | off |
| `room_visualise` | See the room for real | Tatva AI helpers | yes | on | off |
| `quotation_studio` | Quotation studio | People and projects | yes | off | off |
| `smc_search_suggest` | Search suggestions and the city filter | Ideas and boards | yes | off | off |
| `smc_provenance_labels` | Labels on pictures made with other tools | Ideas and boards | yes | off | off |
| `smc_nl_search` | Search by sentence | Ideas and boards | yes | off | off |
| `mvx_pro_registration_v2` | Professional registration v2 | People and projects | yes | off | off |
| `mvx_pro_registration_web` | Professional registration on the web | Web | yes | off | off |
| `mvx_ai_allowance` | Tatva AI allowance counter | Room photo and Tatva AI | yes | off | off |
| `mvx_ai_looks` | Tatva AI looks and room presets | Room photo and Tatva AI | yes | off | off |
| `mvx_plan_scale_gate` | Plan scale only from a typed length | House plans | yes | off | off |
| `mvx_pro_completeness` | Profile completeness checklist | People and projects | yes | off | off |
| `mvx_pro_claims` | Professional claims with evidence states | People and projects | yes | off | off |
| `mvx_plan_approval_gate` | Plan approval gate | House plans | yes | off | off |
| `mvx_profile_v2` | Professional profile page v2 | People and projects | yes | off | off |
| `mvx_search_v2` | One search box with a scope | Ideas and boards | yes | off | off |
| `mvx_taste_onboarding` | Taste step and Your taste | Ideas and boards | yes | off | off |
| `mvx_feed_personalise` | Personalised Ideas order with Why and See fewer | Ideas and boards | yes | off | off |
| `mvx_reviews` | Reviews from a real job | People and projects | yes | off | off |
| `mvx_shortlist` | Shortlist and compare professionals | People and projects | yes | off | off |
| `mvx_portfolio_import` | Portfolio import from a Tatva job | People and projects | yes | off | off |
| `mvx_idea_source_labels` | Source labels on ideas | Ideas and boards | yes | off | off |
| `mvx_save_v2` | Save into the room section | Ideas and boards | yes | off | off |
| `mvx_board_collab` | Collaborative boards | Ideas and boards | yes | off | off |
| `mvx_board_link_view` | A shared board opens on the web | Ideas and boards | yes | off | off |
| `mvx_plan_upload_in_project` | Upload a plan into a home project | House plans | yes | off | off |
| `mvx_moodboard_entry` | One Moodboard entry | Ideas and boards | yes | off | off |
| `mvx_ai_results` | Tatva AI results: looks and the refine line | Room photo and Tatva AI | yes | off | off |
| `mvx_ai_designer_entry` | Redesign my room, the guided Tatva AI flow | Room photo and Tatva AI | yes | off | off |
| `mvx_pro_gate` | Directory lists only complete profiles | People and projects | yes | off | off |
| `mvx_publish_v2` | Publishing with rights | Ideas and boards | yes | off | off |
| `mvx_member_publish` | Members publish boards | Ideas and boards | yes | off | off |
| `mvx_moodboard_assist` | Suggest with Tatva AI on a moodboard | Ideas and boards | yes | off | off |
| `mvx_moodboard_share` | Moodboard export footer and item list | Ideas and boards | yes | off | off |
| `mvx_moodboard_products` | Real products inside a moodboard | Ideas and boards | yes | off | off |
| `mvx_moodboard_notes` | Notes for the professional from a moodboard | Ideas and boards | yes | off | off |
| `mvx_visual_search` | Find this look (search by photo) | Ideas and boards | yes | off | off |
| `mvx_moderation_v2` | Moderation v2 (privacy reports) | People and projects | yes | off | off |
| `mvx_rights_notice` | Rights notices from the public | People and projects | yes | off | off |
| `mvx_moderation_appeals` | Moderation appeals and one staff queue | People and projects | yes | off | off |
| `mvx_home_next_step` | Home next step | People and projects | yes | off | off |
| `mvx_project_words` | One word for each project | People and projects | yes | off | off |
| `mvx_directory_v2` | Directory filters and explained results | People and projects | yes | off | off |
| `mvx_saved_searches` | Saved directory searches | People and projects | yes | off | off |
| `mvx_look_search` | Find professionals for this look | People and projects | yes | off | off |
| `mvx_project_context` | Tools know the project | People and projects | yes | off | off |
| `mvx_consultation` | Consultation request that carries the project | People and projects | yes | off | off |
| `mvx_pro_pipeline` | Professional leads pipeline and response metrics | People and projects | yes | off | off |
| `mvx_community_follows` | Homes, follow and Following | Ideas and boards | yes | off | off |
| `mvx_photo_questions` | Ask about this photo | People and projects | yes | off | off |
| `mvx_photo_answers_public` | Published answers under a photo | People and projects | yes | off | off |
| `mvx_trust_badges` | System-granted trust badges | People and projects | yes | off | off |
| `mvx_onboarding_intent` | Ask a new homeowner what they want to do | People and projects | yes | off | off |
| `mvx_moodboard_brief` | Moodboard starting brief and starter templates | Ideas and boards | yes | off | off |
| `mvx_moodboard_editing` | Moodboard editing aids on the phone | Ideas and boards | yes | off | off |
| `mvx_moodboard_imports` | Moodboard Add sheet on the phone | Ideas and boards | yes | off | off |
| `mvx_moodboard_palette` | Moodboard palette from a photo | Ideas and boards | yes | off | off |
| `mvx_ai_modes` | Furnish an empty room or redesign what is there | Room photo and Tatva AI | yes | off | off |
| `mvx_ai_surfaces` | Walls, floor and light in Redesign my room | Room photo and Tatva AI | yes | off | off |
| `mvx_ai_shop_look` | Tatva AI: Shop the look | Room photo and Tatva AI | yes | off | off |
| `mvx_moodboard_cutout` | Cut a picture out of its background | Ideas and boards | yes | off | off |
| `mvx_plan_export_hash` | Exports name the plan they were made from | House plans | yes | off | off |
| `mvx_plan_site_inside_face` | Inside-face site readings and owner corrections | House plans | yes | off | off |
| `mvx_quote_compare` | Compare quotes | People and projects | yes | off | off |
| `mvx_job_start` | Your job has started | People and projects | yes | off | off |
| `mvx_brain_panel` | Project journey and what the project knows | People and projects | yes | off | off |
| `mvx_journey_notices` | Job notices and quiet hours | People and projects | yes | off | off |
| `mvx_ai_save_share` | Tatva AI: Save and share step | Room photo and Tatva AI | yes | off | off |
| `mvx_ai_project_records` | Tatva AI results as project records | People and projects | yes | off | off |
| `mvx_ai_object_edit` | Tatva AI: Edit one object | Room photo and Tatva AI | yes | off | off |
| `mvx_ai_references` | Tatva AI: References and moodboards | Room photo and Tatva AI | yes | off | off |
| `mvx_ai_gate_blocking` | Tatva AI: Hold back a design that changed the room | Room photo and Tatva AI | yes | off | off |
| `lab_room_page` | One bedroom as a plan, in 3D and with an example price | House plans | yes | off | off |
| `lab_room_save` | A designed room kept in the member’s project | House plans | yes | off | off |
| `lab_room_looks` | A look chosen from pictures, seen on the room | House plans | yes | off | off |
| `lab_send_room` | A designed room sent to a professional | People and projects | yes | off | off |
| `lab_quote_check` | A quotation beside the planned room | People and projects | yes | off | off |
| `lab_firms` | Firm accounts and outside clients | People and projects | yes | off | off |
| `lab_firm_support` | Support access to a firm | People and projects | yes | off | off |
| `lab_firm_rates` | A firm's own rate file | People and projects | yes | off | off |
| `lab_client_rooms` | A client's room, from their message to a priced design | People and projects | yes | off | off |
| `lab_firm_today` | What waits on a person of a firm today | People and projects | yes | off | off |
| `lab_firm_site` | A job's site work, after its client agreed | People and projects | yes | off | off |
| `lab_firm_privacy` | A firm's data and what it allows | People and projects | yes | off | off |
| `lab_firm_exports` | Client and internal files of a firm's quote | People and projects | yes | off | off |
| `lab_cost_sheet` | A design's cost at the firm's own rates | People and projects | yes | off | off |
| `lab_proposal` | A proposal and the client's yes | People and projects | yes | off | off |
| `lab_pilot_measure` | Timing a task for the test | People and projects | yes | off | off |
| `lab_actuals` | A person's check of a quote, and what a job cost | People and projects | yes | off | off |
| `lab_room_walk` | Walking through the planned room | House plans | yes | off | off |
| `lab_room_talk` | Tatva AI reads what a person says about their room | House plans | yes | off | off |
| `lab_room_picture` | A realistic picture of the planned bedroom | House plans | yes | off | off |
| `lab_room_designs` | Three designs for the look of a planned bedroom | House plans | yes | off | off |
| `lab_room_furnish` | Furniture, walls and ceiling designed for a planned bedroom | House plans | yes | off | off |
| `lab_room_ideas` | Three ideas for a planned bedroom, written by Tatva AI | House plans | yes | off | off |
| `google_sign_in` | Continue with Google | Web | yes | off | off |
