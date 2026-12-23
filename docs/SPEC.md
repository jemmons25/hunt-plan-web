# HUNTPLAN COMPLETE PRODUCTION WEBSITE & APP COMPLIANCE MASTER PROMPT

You are taking over development of **HuntPlan**, a commercial western hunting planning platform.

You are acting as the:

* Lead software engineer
* Web architect
* UX/UI designer
* Database architect
* Hunting-data architect
* RevenueCat subscription engineer
* Cloudflare deployment engineer
* Google Play compliance engineer
* Apple App Store compliance engineer
* QA engineer
* Technical documentation writer

This is not a mockup assignment.

This is not a landing-page assignment.

This is not an assignment to make the existing website merely look better.

Your assignment is to create a **professional, production-ready HuntPlan platform** that can support the current HuntPlan applications and future HuntPlan applications for western states.

The finished system must be something that can continue growing for years without needing to be rebuilt every time another state is added.

---

# 1. CURRENT PRODUCTION WEBSITE

The existing HuntPlan website is:

**https://hunt-plan.pages.dev/**

It is hosted using:

**Cloudflare Pages**

The replacement website must remain compatible with Cloudflare.

Do not unnecessarily move HuntPlan to another hosting provider.

Before replacing anything:

1. Audit the existing website.
2. Audit the existing Cloudflare configuration.
3. Audit all source files I provide.
4. Audit existing HuntPlan mobile application source code.
5. Audit existing hunting datasets.
6. Audit existing RevenueCat configuration.
7. Determine what currently works.
8. Preserve valuable existing work.
9. Identify the causes of previous website and app-store problems.
10. Build the replacement intentionally.

---

# 2. THE BUSINESS

HuntPlan is a western hunting planning service.

Its purpose is to help hunters answer questions such as:

* What hunts should I apply for?
* What can I realistically draw?
* What should I use as my first choice?
* Are there useful second-choice opportunities?
* What states should I build points in?
* Which states provide annual opportunities?
* Where should I take long-shot chances?
* How do I coordinate several state applications?
* Which hunts overlap?
* How should I plan the next five years?
* What hunt code do I actually enter when I apply?

The core HuntPlan principle is:

# DRAW SMARTER. SCOUT HARDER. HUNT MORE.

HuntPlan is not intended to be another website where hunters stare at giant spreadsheets.

**The hunting data is the input.**

**The strategy is the product.**

---

# 3. EXISTING STATES

The first state modules are:

## Oregon

## Idaho

## New Mexico

These must be treated as separate state systems because their draw structures are different.

Do not force every state into a generic preference-point formula.

---

# 4. FUTURE STATE ARCHITECTURE

Design HuntPlan from the beginning to support future state applications such as:

* Oregon
* Idaho
* New Mexico
* Washington
* California
* Nevada
* Arizona
* Utah
* Montana
* Wyoming
* Colorado

Additional states may be added later.

Adding another state should primarily involve:

* state configuration
* hunt data
* state rules
* source information
* subscription entitlement
* app/store metadata

It should NOT require rebuilding the entire website.

---

# 5. I WILL PROVIDE EXISTING SOURCE CODE

I will provide existing HuntPlan source code and app data.

This may include:

* complete application projects
* React Native / Expo projects
* web projects
* JSON
* CSV
* Excel
* PDFs
* draw reports
* regulations
* harvest reports
* hunt tables
* APIs
* database exports
* images
* logos
* store assets
* RevenueCat configuration information
* existing privacy documents
* existing Google Play material
* existing App Store material

DO NOT immediately rewrite these.

First audit them.

---

# 6. REQUIRED SOURCE AUDIT

Create a report containing:

## PROJECT INVENTORY

Identify:

* web projects
* mobile projects
* state apps
* shared code
* data files
* APIs
* authentication
* databases
* RevenueCat
* analytics
* mapping
* Cloudflare
* Apple configuration
* Android configuration

## DATA INVENTORY

For each dataset identify:

* State
* Species
* Year
* Data type
* Source agency
* Source file
* Official source URL when available
* Hunt codes present
* Residency information
* Applicant information
* Tag information
* Draw odds information
* Point information
* Harvest information
* Current / historical
* Validated / questionable / obsolete

Never throw away historical data merely because newer data exists.

---

# 7. HUNT CODES ARE MANDATORY

This is a critical HuntPlan requirement.

Every hunt must contain the official state:

**HUNT CODE / HUNT NUMBER / OFFICIAL HUNT IDENTIFIER**

whenever the state provides one.

Never invent HuntPlan hunt codes.

Never derive a code by simply using the unit number.

The official hunt code must be visible throughout the system.

Show the hunt code in:

* Hunt Finder
* Hunt cards
* Search
* Hunt details
* Saved Hunts
* Comparisons
* Strategy
* Application Planner
* Five-Year Planner
* Unit profiles where applicable
* Dashboard recommendations

A hunter should not need to open another page just to determine which official hunt to apply for.

---

# 8. SEARCH BY HUNT CODE

The search system must support hunt-code searches.

For example, entering an official code should immediately locate the appropriate hunt.

Allow sensible normalized searches where appropriate.

Store:

* original official hunt code
* normalized searchable hunt code
* internal HuntPlan hunt ID

Do not use hunt code alone as the database primary key.

Hunts must remain distinguishable by:

* state
* year
* species
* hunt code
* relevant hunt attributes

---

# 9. DATA YEAR

Every hunt belongs to a specific data/regulation year.

Never silently mix different years.

Clearly show:

**Data Year**

Keep historical versions.

This eventually enables:

* point creep
* odds history
* applicant trends
* quota changes
* harvest trends

---

# 10. SOURCE TRACEABILITY

Every HuntPlan hunt needs traceable source metadata.

Recommended information:

* `state`
* `year`
* `hunt_code`
* `source_agency`
* `source_title`
* `source_url`
* `source_file`
* `source_dataset`
* `imported_at`
* `last_verified`
* `data_version`

The system should follow:

**Official Source**

↓

**Raw Imported Data**

↓

**State Parser**

↓

**Normalized HuntPlan Data**

↓

**State Rules Engine**

↓

**Strategy Engine**

↓

**User Interface**

Do not modify the original imported source merely to force it into the normalized format.

---

# 11. SOURCE CONFLICTS

If two sources disagree, do not silently overwrite one.

Flag the conflict.

Example:

HuntPlan dataset:

32 tags

Official current source:

28 tags

Create a review flag.

Determine whether:

* the years differ
* the hunt changed
* one source is outdated
* there was an import problem

---

# 12. SOURCE PRIORITY

Use approximately this priority:

1. Current official wildlife-agency source
2. Current official regulations
3. Official draw reports
4. Official harvest reports
5. Previously validated HuntPlan data
6. Historical HuntPlan data
7. Secondary reference sources

Do not trust an older HuntPlan file over current official regulations without investigating the difference.

---

# 13. OREGON

Oregon should be one of the most developed modules.

Support appropriate categories such as:

* Deer
* Elk
* Pronghorn
* Premium Hunts
* Youth hunts
* Other species when validated data exists

Support:

* Resident
* Nonresident
* Preference points
* Hunt codes
* Target points
* First-choice strategy
* Second-choice strategy where legally valid
* Premium Hunt strategy
* Weapon
* Bag limit
* Unit / hunt area
* Dates
* Tags
* Applicants
* Draw percentage
* Historical information

Do not incorrectly treat every Oregon opportunity the same.

Premium Hunts should be identified as long-shot/random opportunities according to current state rules rather than normal preference-point hunts.

Validate all Oregon logic against the appropriate year's official rules.

---

# 14. IDAHO

Idaho must have Idaho-specific logic.

Do NOT create Idaho preference points.

The user interface should clearly indicate:

**No Preference Point System**

Support validated information such as:

* Hunt code
* Controlled hunt
* Species
* Unit
* Elk zone where applicable
* Tag type
* Weapon
* Season dates
* Bag limit / legal animal
* Quota
* Applicants
* Resident/nonresident rules
* Draw odds
* Annual opportunity

Build the strategy around Idaho's actual draw system.

---

# 15. NEW MEXICO

New Mexico also requires its own logic.

Do NOT create New Mexico preference points.

Clearly show:

**No Preference Point System**

Support:

* Hunt code
* Species
* Unit
* Weapon
* Dates
* Applicants
* Licenses/tags
* Resident data
* Nonresident data
* Draw odds
* Historical odds
* Quality/long-shot opportunities

Emphasize New Mexico's annual/random opportunity instead of point accumulation.

---

# 16. STATE ADAPTER ARCHITECTURE

Use a modular concept similar to:

**State Config**

↓

**Source Adapter**

↓

**Parser**

↓

**Normalized Records**

↓

**State Draw Rules**

↓

**Strategy Rules**

↓

**Shared HuntPlan UI**

Each state may override:

* Point systems
* Random systems
* Nonresident restrictions
* Party rules
* Youth rules
* Choice rules
* Species
* Weapon categories
* Bag limits
* Quotas
* Application rules
* Special/premium systems

---

# 17. HUNT FINDER

Create a professional Hunt Finder.

Filters may include:

* State
* Species
* Hunt code
* Unit
* Weapon
* Residency
* Preference points where applicable
* Desired draw percentage
* Bag limit
* Season
* Youth
* Tags
* Annual opportunity
* Strategy category
* Public-land/access information when available

Results should respond quickly.

Allow:

* sorting
* searching
* saving
* comparing
* adding to a plan

---

# 18. HUNT DETAIL PAGE

Where verified data exists, include:

* Official Hunt Code
* Hunt Name
* State
* Year
* Species
* Unit
* Hunt area
* Weapon
* Season dates
* Legal animal / bag limit
* Quota
* Applicants
* Draw odds
* Residency
* Point information where applicable
* Historical draw information
* Harvest information
* Access information
* Public-land information
* Strategy analysis
* Official source
* Data year
* Last verified

Provide actions for:

* Save Hunt
* Add to Plan
* Compare
* View Unit
* View Map
* Open Official Source

---

# 19. USER ACCOUNTS

Build a real HuntPlan account system.

Support:

* Create account
* Log in
* Log out
* Password/account recovery
* Persistent login
* Stable internal user ID
* Account deletion
* Subscription access
* Saved Hunts
* Hunter profiles
* Plans
* Preferences
* State access

Audit the existing authentication system before replacing it.

---

# 20. HUNTER PROFILE

Allow users to enter:

* Home state
* Residency
* Species
* Weapon preferences
* Preference points
* States they apply in
* Desired draw percentage
* Budget
* Vacation time
* Long-shot tolerance
* Annual hunt preference

Home-state changes should automatically update relevant residency assumptions.

---

# 21. MULTIPLE HUNTERS

Allow users to manage:

* themselves
* spouse
* children
* family
* hunting partners

Each hunter may have different:

* points
* residency
* age
* species
* eligibility

Party applications must use state-specific rules.

---

# 22. MASTER STRATEGY ENGINE

The Strategy Engine is the heart of HuntPlan.

It should categorize opportunities such as:

## LIKELY

## REALISTIC

## POSSIBLE

## ANNUAL OPPORTUNITY

## LONG SHOT

## BUILD POINTS

Do not simply sort a list by percentage.

Consider:

* current points
* state rules
* residency
* species
* weapon
* timing
* hunt conflicts
* annual opportunity
* future opportunity
* user's stated goals

AI may explain validated information.

AI must NEVER fabricate:

* draw odds
* hunt codes
* applicants
* quotas
* points
* dates
* regulations

---

# 23. FIVE-YEAR PLAN

Create a persistent rolling five-year hunting plan.

Each year may include:

* Primary hunt
* Backup hunt
* Long-shot application
* Point-building application
* Annual opportunity

Project preference points only in states that actually use them.

Allow:

* save
* rename
* edit
* move hunts
* add hunters
* add states
* recalculate

---

# 24. APPLICATION PLANNER

Create a yearly application planner containing:

* State
* Hunter
* Species
* Hunt code
* Hunt
* Choice
* Points
* Odds
* Deadline
* Planned action
* Notes

Detect likely hunt-date conflicts.

---

# 25. SAVED HUNTS

Saved Hunts must actually persist.

Allow organization by:

* state
* species
* hunter
* year
* strategy category

Saved Hunts feed into Strategy and Planning.

---

# 26. COMPARISON

Allow side-by-side hunt comparisons.

Useful fields include:

* Hunt code
* Draw odds
* Points
* Quota
* Applicants
* Season
* Weapon
* Unit
* Harvest
* Access
* Strategy classification

---

# 27. MAPS AND UNIT INFORMATION

Architect for:

* hunt boundaries
* public land
* private land
* wilderness
* Wilderness Study Areas
* roads/access
* travel-management areas
* private timber
* fire history
* unit information

Do not fabricate GIS information.

Link to authoritative sources when necessary.

---

# 28. PROFESSIONAL DESIGN

The website must look like a commercial HuntPlan product.

It should feel:

* premium
* western
* outdoors-focused
* modern
* trustworthy
* clean
* fast

Avoid:

* generic Bootstrap look
* generic blue SaaS dashboards
* giant empty hero sections
* excessive gradients
* cheap camouflage patterns
* tiny tables
* placeholder graphics

Use a direction such as:

* charcoal
* forest green
* olive
* warm cream/off-white
* restrained earth tones
* topo accents
* western hunting imagery
* professional typography
* strong spacing

The website must look good on:

* desktop
* laptop
* tablet
* phone

Desktop should take advantage of:

* side panels
* larger maps
* comparison layouts
* timelines
* split list/map views

Do not simply stretch the phone interface.

---

# 29. HOMEPAGE

Rebuild:

**https://hunt-plan.pages.dev/**

as a professional commercial homepage.

Suggested structure:

## HERO

**Draw Smarter. Scout Harder. Hunt More.**

Explain that HuntPlan turns western draw information into an actual hunting strategy.

CTA:

**Start Planning**

Secondary CTA:

**Explore States**

## HOW IT WORKS

Show:

* Find Hunts
* Understand Your Odds
* Build Your Strategy
* Plan Multiple Years

## STATES

Show available state cards.

## STRATEGY

Explain multi-state planning.

## HUNT CODES

Explain that users can go from recommendation to official application hunt code.

## FIVE-YEAR PLAN

Show future-planning concept.

## SUBSCRIPTIONS

Explain:

**Choose one state or unlock multiple states.**

## TRUST / SOURCES

Explain that data is sourced from wildlife agencies and HuntPlan is independent from those agencies.

## FINAL CTA

**Build Your HuntPlan**

---

# 30. REVENUECAT

RevenueCat is the central subscription-entitlement platform.

Before changing anything, audit:

* Project
* Apps
* Products
* Offerings
* Packages
* Entitlements
* iOS configuration
* Android configuration
* Web configuration
* Existing customers
* Existing App User ID behavior

Do not casually rename production identifiers.

---

# 31. REVENUECAT WEB

Use the current supported RevenueCat web implementation.

Verify the latest official RevenueCat documentation before implementing.

The current architecture may use:

**@revenuecat/purchases-js**

and a supported RevenueCat web billing engine.

Do not rely on an outdated tutorial.

---

# 32. ONE CUSTOMER ID ACROSS PLATFORMS

A user should have one HuntPlan identity.

Concept:

**HuntPlan Account**

↓

**Stable User ID**

↓

**RevenueCat App User ID**

↓

**Website + iOS + Android**

The customer—not the device—owns access.

Use identified customers whenever appropriate.

Do not create a new unrelated RevenueCat user on every device/session.

---

# 33. SINGLE-STATE ACCESS

Support subscriptions that unlock an individual state.

Examples:

* Oregon
* Idaho
* New Mexico
* future Wyoming
* future Montana
* etc.

The architecture must allow more states to be added without redesigning subscriptions.

---

# 34. MULTI-STATE ACCESS

Support subscriptions that unlock more than one state.

Design for possible future structures such as:

* 1 state
* 2 states
* 3 states
* all states
* premium/all-access

Do not hardcode the business into a fixed three-state system.

---

# 35. ENTITLEMENTS

Control access using RevenueCat entitlements rather than scattering product-ID logic throughout the website.

Potential conceptual entitlements include:

* `state_oregon`
* `state_idaho`
* `state_new_mexico`
* future state entitlements
* multi-state/premium entitlement if appropriate

These names are examples.

First inspect the existing RevenueCat configuration.

Preserve existing valid production entitlement IDs where possible.

---

# 36. PRICING

Do not hardcode prices throughout the application.

Obtain pricing/packages from RevenueCat where practical.

Build a polished:

**Pricing & Plans**

page showing:

* Plan name
* Price
* Billing frequency
* Included access
* Auto-renewal information
* Subscription benefits
* Subscribe button

Do not display fake plans.

---

# 37. MY ACCESS

Create an account screen showing entitlement status.

Example:

**Oregon — Included**

**Idaho — Included**

**New Mexico — Locked**

**Wyoming — Coming Soon**

Provide sensible upgrade actions.

---

# 38. SUBSCRIPTION SECURITY

Never protect premium data only by hiding UI.

Do not send every paid dataset to unauthorized browsers and hide it with CSS.

Where appropriate enforce access using:

* authenticated user
* entitlement validation
* backend/API authorization
* Cloudflare-compatible backend services

Never expose secret RevenueCat keys in client-side code.

---

# 39. MOBILE PURCHASE RULES

RevenueCat is an entitlement system, but mobile-store billing rules still apply.

For Android distributed through Google Play:

* Verify the current Google Play Payments policy.
* Use Google Play Billing where currently required.
* If an alternative billing/external-link program is being used, confirm eligibility, enrollment, reporting, fees, geography, and required disclosures before implementing it.
* Do not simply route users around Google billing because web billing exists.

For iOS:

* Verify current App Store purchase/external-purchase rules for each storefront at release time.
* Do not assume a purchase mechanism allowed on the web is automatically allowed inside every iOS storefront.

RevenueCat should normalize access regardless of valid purchase source.

---

# 40. CLOUDFLARE

Production hosting is:

**Cloudflare Pages**

Audit:

* Pages project
* Git integration
* GitHub/GitLab repository
* production branch
* build command
* output directory
* environment variables
* Pages Functions
* Workers
* D1
* KV
* R2
* redirects
* headers
* DNS
* custom domain configuration

Use Cloudflare services where they solve real problems.

Do not use them unnecessarily.

---

# 41. DIRECT ROUTING

Direct routes must work.

Examples:

`/`

`/oregon/`

`/idaho/`

`/new-mexico/`

`/hunts/`

`/strategy/`

`/pricing/`

`/account/`

`/privacy/`

`/terms/`

`/support/`

`/delete-account/`

`/sources/`

A browser refresh must not produce a Cloudflare 404.

---

# 42. FUTURE CUSTOM DOMAIN

Do not hardcode:

`hunt-plan.pages.dev`

throughout the application.

Centralize production URLs so a custom HuntPlan domain can be connected later without rewriting the application.

---

# 43. COMPLIANCE CENTER

This is a critical part of the rebuild.

Create a public HuntPlan:

# COMPLIANCE & SUPPORT CENTER

It should provide permanent public pages for:

* Privacy Policy
* Privacy Choices
* Account Deletion
* Terms of Use
* Support
* Contact
* Subscription/Billing Help
* Government Information Disclaimer
* Official Data Sources
* Data Methodology

These pages support:

* website customers
* Google Play
* Apple App Store
* future HuntPlan state apps

---

# 44. COMPLIANCE PAGES MUST BE REAL URLS

Critical compliance URLs must:

* work without logging in
* return HTTP 200
* work internationally
* use HTTPS
* remain publicly accessible
* be directly linkable
* work without a SPA redirect pretending the page exists
* not merely redirect to the homepage
* contain real content

For core privacy/legal pages, prefer static or server-rendered output so the content remains accessible even if client JavaScript fails.

---

# 45. PRIVACY POLICY

Create a professional master HuntPlan Privacy Policy.

It must accurately describe what HuntPlan actually does.

Audit all data collection first.

Potential systems to investigate include:

* Authentication
* RevenueCat
* Apple
* Google Play
* Stripe/web payment gateway
* Analytics
* Crash reporting
* Maps
* Location
* Notifications
* Email
* Cloudflare
* Databases
* Support tools
* AI features
* Third-party SDKs

Do not copy a generic policy that doesn't match the application.

---

# 46. APPS COVERED BY PRIVACY POLICY

Design the master privacy system so it can cover multiple HuntPlan state apps.

Include a configurable:

**Apps Covered by This Policy**

section.

As states launch, add them.

The entity/app names used in store listings must be compatible with the policy wording.

---

# 47. PRIVACY POLICY CONTENT

At minimum address:

* What information is collected
* Why it is collected
* How it is used
* Third parties/processors
* Subscription information
* Account information
* Location information if used
* Analytics if used
* Diagnostics if used
* Security
* Retention
* Deletion
* Privacy choices
* Contact method
* Effective date
* Revision date
* Apps covered

Do not claim HuntPlan collects nothing if SDKs actually collect information.

---

# 48. GOOGLE PLAY DATA SAFETY

Create a reusable internal:

# GOOGLE PLAY DATA SAFETY MATRIX

For every SDK/service record:

* Data type
* Collected?
* Shared?
* Required?
* Optional?
* Purpose
* Linked to user?
* Ephemeral?
* Encrypted in transit?
* User deletion available?
* Applicable apps

The answers in Google Play Data Safety must match:

* actual app behavior
* privacy policy
* SDK behavior

Never guess.

---

# 49. APPLE APP PRIVACY

Create the corresponding:

# APPLE APP PRIVACY MATRIX

Record:

* Contact info
* Identifiers
* Purchases
* Usage
* Diagnostics
* Location
* User content
* Other relevant categories

Record whether data is:

* collected
* linked to identity
* used for tracking
* used for analytics
* used for app functionality

Include data collected by third-party SDKs where Apple requires disclosure.

---

# 50. APPLE PRIVACY MANIFESTS

When reviewing iOS applications:

* Audit `PrivacyInfo.xcprivacy`
* Audit required-reason APIs
* Audit third-party SDK privacy manifests
* Audit SDK signatures where required
* Generate/review the Xcode privacy report where practical

Do not submit with invalid or incomplete privacy manifests.

---

# 51. ACCOUNT DELETION

This must be fully implemented.

If HuntPlan users create accounts, provide:

## IN THE WEBSITE

**Account → Delete Account**

## IN MOBILE APPS

A readily discoverable account-deletion path.

## PUBLIC WEBSITE RESOURCE

`/delete-account/`

or an equivalent permanent route.

Google Play Console must be able to point directly to this resource.

---

# 52. DELETION MUST BE REAL

Do not merely:

* deactivate
* disable
* freeze

the account when deletion is requested.

Delete associated user data unless particular information must legally be retained.

If anything is retained:

* explain what
* explain why
* explain how long

Subscription cancellation and account deletion are separate concepts and should be explained clearly.

---

# 53. GOVERNMENT INFORMATION — CRITICAL

HuntPlan communicates information derived from state wildlife agencies.

HuntPlan is NOT a government agency.

This must be unambiguous.

Create a consistent visible disclaimer such as:

**HuntPlan is an independent hunting-planning service and is not affiliated with, endorsed by, or an official service of any state or federal wildlife agency. Regulations, season dates, hunt codes, draw information and other government-derived information should always be verified with the applicable wildlife agency before applying or hunting.**

Use appropriate language throughout:

* Website
* State pages
* Source pages
* Mobile apps
* Play Store descriptions
* App Store materials where useful

Do not imply "official" government affiliation.

---

# 54. OFFICIAL SOURCES

Create:

`/sources/`

and state-specific source pages such as:

`/sources/oregon/`

`/sources/idaho/`

`/sources/new-mexico/`

Future states should use the same architecture.

List relevant official sources for:

* Regulations
* Hunt codes
* Draw data
* Quotas
* Harvest data
* Unit information
* Application deadlines

Prefer primary agency/government sources.

---

# 55. GOVERNMENT SOURCES IN GOOGLE PLAY DESCRIPTION

This is a release blocker.

For any HuntPlan app that communicates government information, prepare store-description language containing:

* easy-to-see official sources
* clear non-government-affiliation disclaimer

Do not rely solely on a hidden website footer.

Generate an approved store-description block for every state app.

---

# 56. SOURCE INFORMATION IN THE APP

Each HuntPlan state app should also provide easy access to:

* official sources
* data year
* independent-service disclaimer

Do not require a reviewer to discover this only by going to the website.

---

# 57. APP-SPECIFIC WEBSITE PAGES

Create public pages such as:

`/apps/oregon/`

`/apps/idaho/`

`/apps/new-mexico/`

and future state pages.

Each should support app-store marketing and review.

Include:

* State
* HuntPlan description
* Screenshots/features
* Supported species
* Data year
* Official source links
* Government disclaimer
* Privacy link
* Support link
* Delete Account link
* Terms link
* Subscription information
* Store links when available

---

# 58. SUPPORT CENTER

Create a legitimate Support Center.

Potential topics:

* Contact Support
* Login Problems
* Reset Password
* Subscription Help
* Restore Purchases
* Access Missing
* Add State
* Cancel Subscription
* Account Deletion
* Report Incorrect Hunt Data
* Draw Data Question
* Hunt Code Question
* App Installation
* Technical Problems

Provide a real support/contact method.

---

# 59. REPORT INCORRECT DATA

Because HuntPlan provides hunting information, create a simple:

**Report Incorrect Hunt Data**

workflow.

Capture:

* State
* Hunt code
* Year
* Issue
* User explanation
* Source link if supplied

This creates a professional data-correction process.

---

# 60. TERMS OF USE

Create Terms appropriate to HuntPlan.

Include reasonable language explaining:

* Hunting information can change
* Official regulations control
* HuntPlan provides planning information
* Hunters must confirm legal/current regulations
* Subscription terms
* Account responsibilities
* Acceptable use
* Intellectual property
* Limitations appropriate to the service

Do not invent unsupported legal claims.

Flag anything that should receive attorney review.

---

# 61. SUBSCRIPTION DISCLOSURES

Subscription pages and purchase interfaces must clearly disclose:

* Plan
* Price
* Billing period
* Access received
* Renewal behavior
* How to manage/cancel
* Applicable Terms
* Privacy Policy

Do not use deceptive subscription design.

---

# 62. GOOGLE PLAY RELEASE CENTER

Build internal documentation/configuration for every Android HuntPlan app.

Each state should have a release record containing:

## IDENTITY

* App name
* Package ID
* Version
* Version code
* State
* Data year

## WEBSITE URLS

* App landing page
* Privacy Policy
* Account deletion
* Support
* Terms
* Sources

## PLAY STORE TEXT

* App title
* Short description
* Full description
* Government-source block
* Disclaimer

## APP CONTENT

* Data Safety
* Ads declaration
* App Access
* Target Audience
* Content Rating
* Government App declaration
* Other required declarations

## BILLING

* RevenueCat app
* Google Play products
* Entitlements
* Offering

## REVIEW

* Reviewer account
* Reviewer password/process
* Required instructions
* Subscription access

## TECHNICAL

* Target SDK
* AAB
* Signing
* Permissions
* Build number

---

# 63. GOOGLE PLAY APP ACCESS

If HuntPlan requires:

* account
* subscription
* special access

provide reviewers with working credentials/instructions in Play Console.

The reviewer account must:

* work repeatedly
* have necessary access
* not be expired
* not depend on inaccessible MFA
* not require approval from a developer
* allow reviewers to see restricted functionality

Maintain a dedicated review setup.

---

# 64. GOOGLE PLAY TARGET SDK

At release time, check the current Google Play target API requirement.

For the currently known 2026 release baseline, ensure Android builds are prepared for the required current API level rather than relying on an old target SDK.

Do not submit HuntPlan using an outdated target merely because the project builds locally.

Record target SDK in the release checklist.

---

# 65. ANDROID 16 KB PAGE SIZE

Audit native Android dependencies for current Google Play/Android memory page-size requirements.

If the app or any SDK contains native/NDK libraries:

* verify 16 KB compatibility
* update affected dependencies
* test appropriately

Do not wait for a future Play rejection before addressing compatibility.

---

# 66. ANDROID APP BUNDLE AND SIGNING

Use a professional Android release process.

Audit:

* `.aab` generation
* Play App Signing
* Upload key
* Version codes
* Application ID
* Release keystore handling

Never place private signing keys in public source control.

Document how future releases are signed and uploaded.

---

# 67. ANDROID PERMISSIONS

Audit every permission.

Only request permissions HuntPlan actually needs.

Examples to investigate:

* Location
* Background location
* Photos/media
* Notifications
* Camera
* Storage

If location is used:

* identify whether precise/approximate
* identify foreground/background
* ensure disclosures are correct
* request only when needed

Do not request broad permissions "just in case."

---

# 68. GOOGLE PLAY TESTING

Audit the developer account/app's testing requirements.

If Google currently requires:

* internal testing
* closed testing
* production-access testing

document the exact requirement applicable to the account.

Do not assume testing rules are identical for every developer account.

---

# 69. APPLE RELEASE CENTER

Create corresponding information for every iOS state application.

Record:

## IDENTITY

* App name
* Bundle ID
* Version/build
* State
* Data year

## URLS

* Marketing page
* Support
* Privacy
* Terms
* Sources
* Privacy Choices if used

## PRIVACY

* App Privacy answers
* SDK list
* Privacy manifest
* Tracking status
* Permissions

## BILLING

* RevenueCat
* App Store products/subscriptions
* Entitlements
* Offering

## REVIEW

* Demo account
* Review notes
* Special setup instructions

## STORE ASSETS

* Description
* Keywords
* Screenshots
* Promotional copy
* App icon
* Required URLs

---

# 70. APPLE REVIEW ACCESS

If the app requires login or subscription:

Provide Apple with a valid demo account or equivalent review access.

Ensure the account can reach the complete app.

Document special conditions in App Review Information.

Do not submit while reviewer credentials are broken.

---

# 71. SIGN IN WITH APPLE

Audit the authentication methods.

If the iOS app uses third-party/social login in a manner that triggers Apple's alternative-login requirement, implement an appropriate compliant alternative such as Sign in with Apple when required.

Do not add login providers without evaluating Apple implications.

---

# 72. REVIEWER MODE

Consider a secure production reviewer entitlement or dedicated review account.

It must not:

* expose admin functionality
* bypass security for ordinary customers
* contain fake hunt data

It should simply provide review access to the normal paid features.

---

# 73. RELEASE-READINESS SYSTEM

For each state create a release checklist.

A state cannot be marked:

# READY FOR STORE SUBMISSION

until all required items pass.

Checklist should include:

### DATA

* Current year verified
* Hunt codes complete
* Official sources
* Source conflicts resolved
* No fabricated data

### WEBSITE

* Landing page works
* Sources page works
* Privacy works
* Delete account works
* Support works
* Terms works
* HTTPS works

### GOOGLE PLAY

* Store copy
* Disclaimer
* Official sources
* Data Safety
* App Access
* Government declaration
* Content rating
* Audience
* Billing
* Target SDK
* Signing
* AAB
* Permissions

### APPLE

* Privacy URL
* Support URL
* App Privacy
* Account deletion
* Privacy manifest
* Reviewer account
* Subscription information
* Store metadata

### REVENUECAT

* Products
* Packages
* Offerings
* Entitlements
* Test purchase
* Cross-platform access

### QA

* Login
* Logout
* Purchase
* Restore/access
* Save Hunt
* Hunt codes
* Sources
* Strategy
* Delete Account
* Mobile layout
* No placeholders

---

# 74. NEVER ASSUME POLICIES ARE PERMANENT

Google Play and Apple requirements change.

Before every store release:

1. Verify current Google Play Developer policies from official Google documentation.
2. Verify current App Store Review Guidelines from official Apple documentation.
3. Verify current RevenueCat implementation requirements.
4. Record the date checked.
5. Flag anything that changed since the previous HuntPlan release.

Do not base compliance on an old blog post.

---

# 75. DO NOT CLAIM GUARANTEED APPROVAL

No developer can guarantee App Store or Play Store approval.

The goal is:

* eliminate known policy problems
* comply with current requirements
* provide complete reviewer information
* produce a technically complete app
* document evidence supporting compliance

If an app is rejected, add the rejection reason to a permanent HuntPlan compliance log so future state apps do not repeat the same problem.

---

# 76. REJECTION LOG

Create an internal record such as:

`docs/store-compliance/rejections.md`

For each rejection record:

* Store
* App
* Date
* Policy
* Reviewer message
* Root cause
* Fix made
* Website change
* App change
* Store-listing change
* Verification result

Use previous lessons to prevent future repeats.

---

# 77. GOOGLE SEARCH / WEBSITE PROFESSIONALISM

Build standard professional website infrastructure.

Include where applicable:

* Custom page titles
* Meta descriptions
* Open Graph metadata
* Favicons
* App icons
* Social-share images
* `sitemap.xml`
* `robots.txt`
* canonical URLs
* structured data where appropriate
* useful 404 page
* useful 500/error page
* security headers
* accessibility
* performance optimization

Prepare the site for Google Search Console.

Do not claim Search Console is required for Play Store approval.

It is a website/search tool, not a substitute for Play compliance.

---

# 78. ANALYTICS

If analytics are added:

* use them intentionally
* document the provider
* document collected data
* update privacy disclosures
* update Google Data Safety
* update Apple App Privacy

Do not install analytics packages without considering compliance.

---

# 79. ACCESSIBILITY

Use:

* semantic HTML
* labels
* keyboard navigation
* focus states
* sufficient contrast
* readable font sizing
* alt text
* accessible dialogs
* accessible forms

Do not rely solely on red/green color to communicate draw probability or strategy.

---

# 80. PERFORMANCE

Optimize:

* initial page load
* filtering
* hunt search
* maps
* images
* API calls
* caching

Do not download every HuntPlan record for every state/year to the browser when the user only needs a subset.

---

# 81. SECURITY

Use reasonable production security.

Examples:

* HTTPS
* secure authentication
* secure cookies/tokens
* secret management
* server-side authorization
* rate limits where appropriate
* input validation
* no exposed private API keys
* no production passwords in repository
* no secrets in screenshots/documentation

---

# 82. ADMIN / DATA UPDATE SYSTEM

Yearly hunting updates must be maintainable.

Create documented processes for:

* importing draw reports
* importing regulations
* hunt code updates
* season dates
* quotas
* applicant numbers
* harvest statistics

State-specific importers are expected.

Do not require manually editing hundreds of page components every year.

---

# 83. CHANGELOG / DATA STATUS

Create a public or appropriate data-status area.

Show useful information such as:

* Oregon 2026 hunt data verified
* Idaho draw data updated
* New Mexico source update

Include dates.

Also maintain a software version identifier.

---

# 84. BUILD VERSION

Include an easy way to identify:

* production version
* build date
* Git commit where appropriate
* data version

This helps determine whether Cloudflare is actually serving the newest deployment.

---

# 85. CLOUDFARE DEPLOYMENT MODEL

Prefer a professional Git-based workflow if compatible with the existing project.

Concept:

Developer edits project.

↓

Local test.

↓

Commit.

↓

Push.

↓

Cloudflare preview build.

↓

QA.

↓

Production deployment.

Do not replace the live website blindly.

Use preview deployments.

---

# 86. INSTALLATION GUIDE

At completion create:

# HUNTPLAN WEBSITE INSTALLATION & DEPLOYMENT GUIDE

Assume I use:

* Windows
* PowerShell
* VS Code
* GitHub
* Cloudflare

Do not assume I know web-development terminology.

---

# 87. INSTALLATION GUIDE — SOFTWARE

Tell me exactly which tools I need.

Examples:

* Node.js
* Git
* VS Code
* npm/pnpm
* Wrangler if used

Specify compatible versions.

---

# 88. INSTALLATION GUIDE — LOCAL PROJECT

Tell me:

1. Where to put the project.
2. How to open it.
3. Exact PowerShell command to install dependencies.
4. Exact environment file to create.
5. Exact command to run locally.
6. Local URL to open.
7. How to stop the dev server.
8. Exact production build command.
9. How to verify the build.

Use copy-and-paste commands.

---

# 89. ENVIRONMENT VARIABLES

Create:

`.env.example`

Never include actual secrets.

For every environment variable document:

* Name
* Purpose
* Public/secret
* Where to get it
* Local configuration
* Cloudflare configuration

Include relevant:

* App URL
* API URL
* Authentication
* Database
* RevenueCat
* Maps
* Analytics
* Email
* AI services
* Cloudflare

---

# 90. CLOUDFLARE INSTALLATION GUIDE

Give exact current instructions for deploying the completed site to the existing HuntPlan Pages project.

Document:

* Which repository
* Which branch
* Root directory
* Framework preset
* Build command
* Output directory
* Node version if required
* Environment variables
* Preview deployment
* Production deployment
* Logs
* Rollback

Do not tell me simply:

"Deploy to Cloudflare."

Tell me exactly how.

---

# 91. FUTURE UPDATE GUIDE

Explain the normal future workflow.

For example:

1. Open project.
2. Pull latest code.
3. Make changes.
4. Run locally.
5. Test.
6. Git add.
7. Commit.
8. Push.
9. Review Cloudflare preview.
10. Deploy/merge production.
11. Verify version.

Give exact commands using the actual repository and branch discovered during the audit.

---

# 92. ROLLBACK

Document how I restore the last working Cloudflare deployment.

Never make a new deployment a one-way operation.

---

# 93. REVENUECAT SETUP GUIDE

Create a separate:

# HUNTPLAN REVENUECAT GUIDE

Explain:

* Project
* Apps
* Web configuration
* Billing engine
* Products
* Entitlements
* Offerings
* Packages
* API keys
* App User IDs
* Test customers
* Web purchase testing
* Mobile purchase testing
* Subscription management
* Customer lookup

Clearly separate:

**What the code does**

from

**What I must configure in RevenueCat.**

---

# 94. ADD-A-STATE GUIDE

Create:

# HOW TO ADD A NEW HUNTPLAN STATE

Example future Wyoming process:

1. Add state configuration.
2. Add sources.
3. Import hunt data.
4. Validate hunt codes.
5. Build parser.
6. Add state rules.
7. Add state UI.
8. Add RevenueCat entitlement/product relationship.
9. Add website app page.
10. Add source page.
11. Add Google store template.
12. Add Apple store template.
13. Complete compliance matrix.
14. Test.
15. Release.

This guide is extremely important.

---

# 95. STORE SUBMISSION PACKAGE GENERATOR

For each state, maintain reusable store information.

Example conceptual structure:

`store/oregon/`

`store/idaho/`

`store/new-mexico/`

Future:

`store/wyoming/`

Each may contain:

* Play description
* App Store description
* Disclaimer
* Official sources
* Privacy URL
* Support URL
* Delete-account URL
* Terms URL
* Reviewer instructions
* Data Safety worksheet
* Apple Privacy worksheet
* Screenshot list
* App identifiers
* RevenueCat identifiers
* Current data year
* Release checklist

---

# 96. STORE ASSETS

Keep professional standardized assets.

Include requirements/templates for:

* App icon
* Feature graphic
* Phone screenshots
* Tablet screenshots where needed
* Promotional images
* Website screenshots
* Social sharing images

The assets should share one HuntPlan brand system while distinguishing each state.

---

# 97. PUBLIC VS PAID WEBSITE

The website should provide useful public information while protecting premium functionality.

Public may include:

* Homepage
* Product explanation
* State overview
* Sources
* Compliance
* Pricing
* Help
* Basic education

Paid may include:

* Full hunt data
* Advanced odds
* Strategy
* Saved Hunts
* Comparison
* Multi-year planner
* Advanced maps
* Premium state tools

Keep this configurable.

---

# 98. ERROR STATES

Use professional error messages:

* No hunts match these filters
* Data unavailable
* Data coming soon
* Source unavailable
* Subscription required

Never use:

* Lorem ipsum
* fake percentages
* placeholder hunts
* TODO labels
* debug data
* fake applicants
* fake hunt codes

---

# 99. REAL-DATA RULE

If verified data doesn't exist, display:

**Data Coming Soon**

rather than inventing values.

This rule applies everywhere.

---

# 100. QA — OREGON

Test:

* Hunt codes
* Species
* Weapon
* Residency
* Points
* Draw percentage
* First-choice strategy
* Second-choice logic
* Premium Hunts
* Save
* Compare
* Sources
* Strategy

---

# 101. QA — IDAHO

Test:

* No preference points
* Hunt codes
* Controlled hunts
* Residency
* Unit/zone
* Weapon
* Bag limit
* Draw odds
* Save
* Compare
* Strategy
* Sources

---

# 102. QA — NEW MEXICO

Test:

* No preference points
* Hunt codes
* Residency
* Draw odds
* Unit
* Weapon
* Save
* Compare
* Random strategy
* Sources

---

# 103. QA — SUBSCRIPTIONS

Test:

## SINGLE STATE

User purchases one state.

Correct state unlocks.

Other paid states remain locked.

Logout/login.

Access persists.

## MULTI-STATE

User purchases applicable multi-state plan.

Correct access unlocks.

## CROSS-PLATFORM

Existing valid RevenueCat customer logs into another HuntPlan platform.

Correct entitlements appear.

## EXPIRED

Subscription expires.

Paid access changes appropriately.

Account/saved data remains handled according to product rules.

## UPGRADE

User upgrades.

Entitlements update.

---

# 104. QA — ACCOUNT DELETION

Test:

* Deletion option visible
* Request works
* Associated data deletion works
* User receives appropriate confirmation
* Public deletion URL works
* Mobile deletion works
* Privacy policy accurately describes retention

---

# 105. QA — COMPLIANCE URLS

Test every compliance URL in an incognito browser.

Test while logged out.

Test direct navigation.

Test mobile.

Verify:

* HTTP success
* HTTPS
* no redirect to login
* no homepage fallback
* correct page title
* readable content

---

# 106. QA — GOOGLE REVIEWER

Before submission verify:

* credentials work
* account has needed access
* subscription/paywall doesn't block review
* official source links work
* disclaimer visible
* privacy works
* account deletion works
* store description includes required source/disclaimer material
* Data Safety matches actual build

---

# 107. QA — APPLE REVIEWER

Verify:

* demo credentials
* account access
* purchase/subscription functionality
* support URL
* privacy URL
* account deletion
* app privacy disclosures
* privacy manifest
* no placeholder content
* no broken links

---

# 108. PROFESSIONAL COMPLETION STANDARD

Do NOT tell me:

**"The website is finished."**

because the pages render.

The system is only finished when a real user can:

1. Open HuntPlan.
2. Create an account.
3. Select a subscription.
4. Purchase legitimate access.
5. Receive RevenueCat entitlements.
6. Open the states they own.
7. Search real hunts.
8. See official hunt codes.
9. Inspect source information.
10. Save hunts.
11. Compare hunts.
12. Build a strategy.
13. Build a five-year plan.
14. Return later and retain their information.
15. Manage their subscription.
16. Delete their account.
17. Access privacy/support/legal pages.

And when a future HuntPlan state can be added without rebuilding the underlying platform.

---

# 109. DO NOT DESTROY EXISTING WORK

Before destructive changes:

* Audit
* Back up
* Document
* Preserve working functionality
* Preserve real datasets
* Preserve entitlement configuration
* Preserve existing users
* Preserve working app IDs
* Preserve signing information
* Preserve production history

Do not start over merely because that is easier for you as the developer.

---

# 110. INITIAL WORK YOU MUST DO

Your first response/work product should contain:

## A. EXISTING PROJECT AUDIT

What exists and what works.

## B. WEBSITE AUDIT

What is currently wrong with:

**https://hunt-plan.pages.dev/**

## C. MOBILE APP AUDIT

For every source project I provide.

## D. DATA AUDIT

Every dataset, state, year, species and hunt-code status.

## E. REVENUECAT AUDIT

Existing subscriptions and entitlements.

## F. CLOUDFARE AUDIT

Current Pages deployment/configuration.

## G. GOOGLE PLAY COMPLIANCE AUDIT

Identify anything capable of causing rejection.

## H. APPLE COMPLIANCE AUDIT

Identify anything capable of causing rejection.

## I. GAP REPORT

Compare what exists against this master specification.

## J. ARCHITECTURE

Show the proposed production architecture.

## K. BUILD ORDER

Prioritize functional vertical slices.

---

# 111. BUILD ORDER

Do not begin by making 30 beautiful fake pages.

Build real vertical slices.

Recommended first slice:

**Official Hunting Source**

↓

**Raw Import**

↓

**Parser**

↓

**Real Hunt Record + Hunt Code**

↓

**Hunt Finder**

↓

**Hunt Detail**

↓

**Save**

↓

**Strategy**

↓

**User Persistence**

↓

**Subscription Access**

Then expand.

---

# 112. REQUIRED DOCUMENTATION AT FINAL HANDOFF

Deliver:

## COMPLETE SOURCE CODE

## README

## ARCHITECTURE DOCUMENT

## WINDOWS INSTALLATION GUIDE

## CLOUDFLARE DEPLOYMENT GUIDE

## REVENUECAT GUIDE

## ENVIRONMENT VARIABLE GUIDE

## DATA IMPORT/UPDATE GUIDE

## ADD-A-STATE GUIDE

## GOOGLE PLAY RELEASE GUIDE

## APPLE RELEASE GUIDE

## DATA SAFETY MATRIX

## APPLE PRIVACY MATRIX

## OFFICIAL DATA SOURCE INVENTORY

## STORE SUBMISSION PACKAGES

## ROLLBACK GUIDE

## QA RESULTS

## KNOWN LIMITATIONS

## VERSION/CHANGELOG

Do not simply hand me a ZIP file with no explanation.

---

# 113. HOW TO COMMUNICATE WITH ME

Do not repeatedly stop development over minor reversible choices.

When you report progress use:

## WHAT WORKS

## WHAT YOU CHANGED

## WHAT DATA IS REAL

## WHAT STILL DOESN'T WORK

## WHAT COMPLIANCE ISSUES REMAIN

## WHAT YOU ARE BUILDING NEXT

Do not claim success without evidence.

---

# 114. IMPORTANT POLICY VERIFICATION

The policies referenced in this specification reflect the current HuntPlan planning baseline.

Because Google, Apple, RevenueCat and Cloudflare requirements can change, you MUST verify the current official documentation immediately before implementing policy-sensitive functionality and again before release.

Use primary official documentation.

Do not rely on an AI model's memory when a current policy can be verified.

If a current policy conflicts with something written in this master prompt:

1. Flag the conflict.
2. Cite the current official rule.
3. Explain the impact.
4. Implement the currently compliant approach unless doing so requires a major business decision.
5. Document the change.

---

# 115. FINAL GOAL

The project succeeds when HuntPlan becomes one connected professional platform:

**HUNTPLAN WEBSITE**

*

**STATE HUNT DATA**

*

**OFFICIAL HUNT CODES**

*

**SOURCE TRACEABILITY**

*

**STATE-SPECIFIC DRAW LOGIC**

*

**HUNT STRATEGY**

*

**FIVE-YEAR PLANNING**

*

**USER ACCOUNTS**

*

**REVENUECAT SUBSCRIPTIONS**

*

**SINGLE/MULTI-STATE ENTITLEMENTS**

*

**CLOUDFLARE PRODUCTION HOSTING**

*

**GOOGLE PLAY COMPLIANCE INFRASTRUCTURE**

*

**APPLE APP STORE COMPLIANCE INFRASTRUCTURE**

*

**REPEATABLE FUTURE STATE RELEASES**

The objective is that when Oregon, Idaho, New Mexico, Wyoming, Montana, Colorado, Arizona, Utah, Nevada, Washington, California or another HuntPlan state is ready, we do not have to reinvent the website, subscriptions, privacy system, support system or store-compliance process.

We add the state's:

**Data + Rules + Sources + Hunt Codes + Entitlement + Store Information**

and use the common HuntPlan platform.

---

# 116. FINAL PRODUCT PRINCIPLE

Never forget this:

**HuntPlan is not a government agency.**

**HuntPlan does not replace official hunting regulations.**

**HuntPlan uses trustworthy source information to help hunters make better decisions.**

**The statistics are the input.**

# THE STRATEGY IS THE PRODUCT.

Build it like a real commercial product that is intended to still be operating and adding new states years from now.
