// Luma safety rules: every threshold, tier, copy and source in one place, so a
// clinician can review and adjust them here.
//
// verified: true  = the cited page was read and supports the threshold.
// verified: false = the page could not be reached by automated fetch (403,
//                   paywall or CAPTCHA); a person must check it.
// All rules: clinicalReview "pending" until a clinician signs off.
//
// Tiers:
//   discuss — "Worth discussing with a doctor": calm card, dismissible,
//             snoozable for one cycle, never a push notification.
//   urgent  — "Seek care promptly": shown immediately, can be closed but
//             comes back if new data triggers it again.

export const NOT_ADVICE = "This isn't medical advice.";
export const EMERGENCY = "In India, call 112 in an emergency.";

const NHS_HEAVY = {
  name: "NHS: Heavy periods (reviewed 19 Sep 2024)",
  url: "https://www.nhs.uk/conditions/heavy-periods/",
  verified: true,
};
const NICE_NG88 = {
  name: "NICE NG88: Heavy menstrual bleeding",
  url: "https://www.nice.org.uk/guidance/ng88",
  verified: false,
};
const ACOG_AUB = {
  name: "ACOG: Abnormal uterine bleeding / Committee Opinion 651",
  url: "https://www.acog.org/clinical/clinical-guidance/committee-opinion/articles/2015/12/menstruation-in-girls-and-adolescents-using-the-menstrual-cycle-as-a-vital-sign",
  verified: false,
};
const FDA_TAMPONS = {
  name: "FDA: Tampons (2026)",
  url: "https://www.fda.gov/medical-devices/menstrual-product-options-facts-and-safe-use/tampons",
  verified: true,
};

export const RULES = {
  "long-gap": {
    tier: "discuss",
    enabled: true,
    clinicalReview: "pending",
    thresholds: { days: 90 },
    title: "It's been a while since your last period",
    why: "Going three months or more without a period is worth checking with a doctor. There are many possible reasons, and most can be looked into simply.",
    action: "If pregnancy is possible, a test can help rule it out. Otherwise, consider booking a routine appointment.",
    sources: [
      {
        name: "NHS: Periods (see a GP after 3 missed periods and a negative test)",
        url: "https://www.nhs.uk/conditions/periods/",
        verified: true,
      },
      {
        name: "International PCOS Guideline 2023: any cycle > 90 days is irregular",
        url: "https://academic.oup.com/jcem/article/108/10/2447/7242360",
        verified: true,
      },
      { name: "NICE CKS: Amenorrhoea", url: "https://cks.nice.org.uk/topics/amenorrhoea/", verified: false },
    ],
  },
  irregular: {
    tier: "discuss",
    enabled: true,
    clinicalReview: "pending",
    thresholds: { short: 21, long: 35, count: 3, window: 6, spread: 9 },
    title: "Your cycle lengths have been irregular",
    why: "Cycles shorter than 21 days or longer than 35 days, or lengths that change a lot from cycle to cycle, are worth mentioning to a doctor when they keep happening.",
    action: "Consider a routine appointment. The doctor visit summary in Insights can help.",
    sources: [
      {
        name: "International PCOS Guideline 2023: < 21 or > 35 days (3+ years after first period)",
        url: "https://academic.oup.com/jcem/article/108/10/2447/7242360",
        verified: true,
        note: "Read from the page summary; the full table was truncated.",
      },
      {
        name: "FIGO 2018 normal limits of regularity (variation ≤ 7–9 days)",
        url: "https://obgyn.onlinelibrary.wiley.com/doi/full/10.1002/ijgo.12666",
        verified: false,
      },
    ],
  },
  "long-periods": {
    tier: "discuss",
    enabled: true,
    clinicalReview: "pending",
    thresholds: { days: 7, count: 2, window: 3 },
    title: "Your periods have been lasting longer than 7 days",
    why: "Bleeding for more than 7 days is one of the signs doctors use to decide whether periods are heavy.",
    action: "Consider a routine appointment, especially if you also feel tired or short of breath.",
    sources: [NHS_HEAVY, NICE_NG88],
  },
  heavy: {
    tier: "discuss",
    enabled: true,
    clinicalReview: "pending",
    thresholds: { veryHeavyDays: 2, rapidHours: 2, rapidRun: 3, periods: 2, window: 6 },
    title: "Your periods may be heavier than usual",
    why: "Very heavy flow, changing products every 1–2 hours, clots larger than about 2.5 cm, or bleeding through to clothes or bedding are common signs of heavy periods. Heavy periods can be treated.",
    action: "Consider a routine appointment. If you often feel tired or short of breath, mention that too.",
    sources: [NHS_HEAVY, NICE_NG88, ACOG_AUB],
  },
  "heavy-now": {
    tier: "urgent",
    // Off until a clinician signs off: the "soaking through every hour" urgent
    // threshold comes from ACOG, which could not be verified, and the NHS page
    // has no urgent advice for this.
    enabled: false,
    clinicalReview: "pending",
    thresholds: { changeHours: 1, run: 2, lookbackHours: 3 },
    title: "Very heavy bleeding with dizziness",
    why: "Soaking through a product every hour together with feeling dizzy or faint can mean you are losing a lot of blood.",
    action: "Please get medical help now. Sit or lie down, and don't drive yourself.",
    sources: [ACOG_AUB],
  },
  intermenstrual: {
    tier: "discuss",
    enabled: true,
    clinicalReview: "pending",
    thresholds: { cycles: 2, marginDays: 1 },
    title: "Bleeding between periods",
    why: "Bleeding or spotting between periods, if it keeps happening, is worth checking with a doctor.",
    action: "Consider a routine appointment. Mention whether it happens after sex.",
    sources: [
      {
        name: "NHS: Heavy periods (see a GP for bleeding between periods or after sex)",
        url: "https://www.nhs.uk/conditions/heavy-periods/",
        verified: true,
      },
      ACOG_AUB,
    ],
  },
  "severe-pain": {
    tier: "discuss",
    enabled: true,
    clinicalReview: "pending",
    thresholds: { periods: 2, window: 6 },
    title: "Period pain has been severe",
    why: "Period pain that is severe or stops you doing everyday things is worth talking to a doctor about. It is common, and there are treatments that help.",
    action: "Consider a routine appointment. Note what helps and what doesn't.",
    sources: [
      {
        name: "NHS: Heavy periods (see a GP for severe pain)",
        url: "https://www.nhs.uk/conditions/heavy-periods/",
        verified: true,
      },
      {
        name: "ESHRE Endometriosis guideline 2022",
        url: "https://www.eshre.eu/Guideline/Endometriosis",
        verified: false,
      },
    ],
  },
  "baseline-shift": {
    tier: "discuss",
    enabled: true,
    clinicalReview: "pending",
    thresholds: { recent: 3, earlier: 6, mads: 2, minDays: 5, minDurationDays: 2 },
    title: "Your cycle has changed from your usual pattern",
    why: "Your last few cycles are noticeably different from your own earlier pattern. Changes can have everyday causes, but a lasting change is worth mentioning to a doctor.",
    action: "Consider mentioning it at your next appointment.",
    productAssumption: true,
    sources: [
      {
        name: "Luma personal-baseline rule (product assumption, not a clinical guideline)",
        url: null,
        verified: true,
      },
    ],
  },
  tss: {
    tier: "urgent",
    enabled: true,
    clinicalReview: "pending",
    thresholds: { products: ["Tampon", "Cup", "Disc"], recentHours: 24 },
    symptoms: ["Fever", "Vomiting", "Diarrhoea", "Rash", "Dizziness", "Fainting"],
    title: "Remove your product and get care now",
    why: "Fever, vomiting, diarrhoea, a rash, dizziness or fainting while using a tampon (or soon after) can be signs of toxic shock syndrome, which is rare but serious.",
    action: "Remove the tampon, cup or disc now, and contact a doctor or go to the nearest emergency department. Tell them you were using it.",
    sources: [
      FDA_TAMPONS,
      {
        name: "CDC: Toxic shock syndrome case definition (2011), surveillance only",
        url: "https://ndc.services.cdc.gov/case-definitions/toxic-shock-syndrome-2011/",
        verified: true,
      },
    ],
    notes:
      "FDA also lists chills and nausea; nausea alone is very common around periods, so it is not a trigger here. Cups and discs are included as a product assumption.",
  },
  "tampon-overdue": {
    tier: "product",
    enabled: true,
    clinicalReview: "pending",
    handledBy: "timer.js (8-hour wear limit)",
    thresholds: { hours: 8 },
    title: "Tampon wear limit reached",
    why: "A single tampon shouldn't be worn for more than 8 hours.",
    action: "Remove it now.",
    sources: [FDA_TAMPONS],
  },
};

// Conditions that pause cycle-based rules (urgent rules still run).
export const PAUSING = /hormon|contracept|pregnan|breastfeed/i;
