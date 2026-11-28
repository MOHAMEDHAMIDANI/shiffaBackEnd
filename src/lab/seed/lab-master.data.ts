/**
 * LIS master catalog: tests, reference / critical ranges and panels.
 * Ranges are common adult values in the units used by Algerian labs
 * (g/L, mg/L) and MUST be reviewed by a biologist before production.
 * Each lab can override ranges for its own analyzers.
 */
/* eslint-disable */
export const LAB_MASTER: { _review?: string; version: number; tests: any[]; panels: any[] } = {
  "_review": "Reference and critical ranges are common adult values (units used in Algerian labs: g/L, mg/L). They MUST be reviewed by a biologist before production. Each lab can override ranges for its own analyzers.",
  "version": 1,
  "tests": [
    {
      "code": "HB",
      "loinc": "718-7",
      "fr": "Hémoglobine",
      "en": "Hemoglobin",
      "ar": "الهيموغلوبين",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "g/dL",
      "decimals": 1,
      "deltaPct": 20,
      "tat": 4,
      "synonyms": [
        "hgb",
        "hemoglobine"
      ],
      "ranges": [
        {
          "sex": "M",
          "ageMinDays": 6570,
          "low": 13,
          "high": 17,
          "criticalLow": 7,
          "criticalHigh": 20
        },
        {
          "sex": "F",
          "ageMinDays": 6570,
          "low": 12,
          "high": 16,
          "criticalLow": 7,
          "criticalHigh": 20
        },
        {
          "ageMaxDays": 6569,
          "low": 11,
          "high": 15.5,
          "criticalLow": 7,
          "criticalHigh": 20
        }
      ]
    },
    {
      "code": "HT",
      "loinc": "4544-3",
      "fr": "Hématocrite",
      "en": "Hematocrit",
      "ar": "الهيماتوكريت",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "%",
      "decimals": 1,
      "tat": 4,
      "ranges": [
        {
          "sex": "M",
          "low": 40,
          "high": 52,
          "criticalLow": 20,
          "criticalHigh": 60
        },
        {
          "sex": "F",
          "low": 36,
          "high": 47,
          "criticalLow": 20,
          "criticalHigh": 60
        }
      ]
    },
    {
      "code": "GR",
      "loinc": "789-8",
      "fr": "Globules rouges",
      "en": "Red blood cells",
      "ar": "الكريات الحمراء",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "10^12/L",
      "decimals": 2,
      "tat": 4,
      "ranges": [
        {
          "sex": "M",
          "low": 4.5,
          "high": 5.9
        },
        {
          "sex": "F",
          "low": 4.0,
          "high": 5.2
        }
      ]
    },
    {
      "code": "VGM",
      "loinc": "787-2",
      "fr": "VGM",
      "en": "MCV",
      "ar": "متوسط حجم الكرية",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "fL",
      "decimals": 1,
      "tat": 4,
      "ranges": [
        {
          "low": 80,
          "high": 100
        }
      ]
    },
    {
      "code": "TCMH",
      "loinc": "785-6",
      "fr": "TCMH",
      "en": "MCH",
      "ar": "متوسط هيموغلوبين الكرية",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "pg",
      "decimals": 1,
      "tat": 4,
      "ranges": [
        {
          "low": 27,
          "high": 32
        }
      ]
    },
    {
      "code": "CCMH",
      "loinc": "786-4",
      "fr": "CCMH",
      "en": "MCHC",
      "ar": "تركيز هيموغلوبين الكرية",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "g/dL",
      "decimals": 1,
      "tat": 4,
      "ranges": [
        {
          "low": 32,
          "high": 36
        }
      ]
    },
    {
      "code": "GB",
      "loinc": "6690-2",
      "fr": "Globules blancs",
      "en": "White blood cells",
      "ar": "الكريات البيضاء",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "10^9/L",
      "decimals": 2,
      "deltaPct": 50,
      "tat": 4,
      "synonyms": [
        "leucocytes",
        "wbc"
      ],
      "ranges": [
        {
          "low": 4,
          "high": 10,
          "criticalLow": 2,
          "criticalHigh": 30
        }
      ]
    },
    {
      "code": "PNN",
      "loinc": "751-8",
      "fr": "Polynucléaires neutrophiles",
      "en": "Neutrophils",
      "ar": "العدلات",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "10^9/L",
      "decimals": 2,
      "tat": 4,
      "ranges": [
        {
          "low": 1.8,
          "high": 7.5,
          "criticalLow": 0.5
        }
      ]
    },
    {
      "code": "LYM",
      "loinc": "731-0",
      "fr": "Lymphocytes",
      "en": "Lymphocytes",
      "ar": "اللمفاويات",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "10^9/L",
      "decimals": 2,
      "tat": 4,
      "ranges": [
        {
          "low": 1.0,
          "high": 4.0
        }
      ]
    },
    {
      "code": "MONO",
      "loinc": "742-7",
      "fr": "Monocytes",
      "en": "Monocytes",
      "ar": "الوحيدات",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "10^9/L",
      "decimals": 2,
      "tat": 4,
      "ranges": [
        {
          "low": 0.2,
          "high": 1.0
        }
      ]
    },
    {
      "code": "EOS",
      "loinc": "711-2",
      "fr": "Polynucléaires éosinophiles",
      "en": "Eosinophils",
      "ar": "الحمضات",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "10^9/L",
      "decimals": 2,
      "tat": 4,
      "ranges": [
        {
          "low": 0,
          "high": 0.5
        }
      ]
    },
    {
      "code": "BASO",
      "loinc": "704-7",
      "fr": "Polynucléaires basophiles",
      "en": "Basophils",
      "ar": "القعدات",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "10^9/L",
      "decimals": 2,
      "tat": 4,
      "ranges": [
        {
          "low": 0,
          "high": 0.1
        }
      ]
    },
    {
      "code": "PLQ",
      "loinc": "777-3",
      "fr": "Plaquettes",
      "en": "Platelets",
      "ar": "الصفائح الدموية",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "10^9/L",
      "decimals": 0,
      "deltaPct": 50,
      "tat": 4,
      "synonyms": [
        "plaquettes",
        "plt"
      ],
      "ranges": [
        {
          "low": 150,
          "high": 400,
          "criticalLow": 50,
          "criticalHigh": 1000
        }
      ]
    },
    {
      "code": "VS",
      "loinc": "4537-7",
      "fr": "Vitesse de sédimentation (1re heure)",
      "en": "ESR (1st hour)",
      "ar": "سرعة الترسب",
      "section": "HEMATO",
      "tube": "CITRATE_VS",
      "specimen": "BLOOD",
      "unit": "mm",
      "decimals": 0,
      "tat": 4,
      "synonyms": [
        "vs",
        "esr"
      ],
      "ranges": [
        {
          "sex": "M",
          "low": 0,
          "high": 15
        },
        {
          "sex": "F",
          "low": 0,
          "high": 20
        }
      ]
    },
    {
      "code": "GROUPAGE",
      "loinc": "882-1",
      "fr": "Groupage sanguin ABO / Rhésus",
      "en": "ABO / Rh blood group",
      "ar": "فصيلة الدم",
      "section": "HEMATO",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "resultType": "CHOICE",
      "tat": 4,
      "synonyms": [
        "groupe sanguin",
        "rhesus"
      ],
      "choices": [
        {
          "value": "A+"
        },
        {
          "value": "A-"
        },
        {
          "value": "B+"
        },
        {
          "value": "B-"
        },
        {
          "value": "AB+"
        },
        {
          "value": "AB-"
        },
        {
          "value": "O+"
        },
        {
          "value": "O-"
        }
      ]
    },
    {
      "code": "TP",
      "loinc": "5894-1",
      "fr": "Taux de prothrombine",
      "en": "Prothrombin ratio",
      "ar": "نسبة البروثرومبين",
      "section": "COAG",
      "tube": "CITRATE",
      "specimen": "BLOOD",
      "unit": "%",
      "decimals": 0,
      "tat": 4,
      "ranges": [
        {
          "low": 70,
          "high": 100,
          "criticalLow": 20
        }
      ]
    },
    {
      "code": "INR",
      "loinc": "6301-6",
      "fr": "INR",
      "en": "INR",
      "ar": "INR",
      "section": "COAG",
      "tube": "CITRATE",
      "specimen": "BLOOD",
      "unit": null,
      "decimals": 2,
      "deltaPct": 30,
      "tat": 4,
      "ranges": [
        {
          "low": 0.8,
          "high": 1.2,
          "criticalHigh": 5,
          "text": "Sous AVK : cible selon l'indication (souvent 2 à 3)"
        }
      ]
    },
    {
      "code": "TCA",
      "loinc": "63561-5",
      "fr": "TCA (ratio patient / témoin)",
      "en": "aPTT ratio",
      "ar": "نسبة TCA",
      "section": "COAG",
      "tube": "CITRATE",
      "specimen": "BLOOD",
      "unit": null,
      "decimals": 2,
      "tat": 4,
      "ranges": [
        {
          "low": 0.8,
          "high": 1.2,
          "criticalHigh": 3
        }
      ]
    },
    {
      "code": "FIB",
      "loinc": "3255-7",
      "fr": "Fibrinogène",
      "en": "Fibrinogen",
      "ar": "الفيبرينوجين",
      "section": "COAG",
      "tube": "CITRATE",
      "specimen": "BLOOD",
      "unit": "g/L",
      "decimals": 2,
      "tat": 4,
      "ranges": [
        {
          "low": 2,
          "high": 4,
          "criticalLow": 1
        }
      ]
    },
    {
      "code": "GLY",
      "loinc": "1558-6",
      "fr": "Glycémie à jeun",
      "en": "Fasting glucose",
      "ar": "السكر في الدم صائم",
      "section": "BIOCHIMIE",
      "tube": "FLUORURE",
      "specimen": "BLOOD",
      "unit": "g/L",
      "decimals": 2,
      "fasting": true,
      "deltaPct": 50,
      "tat": 4,
      "synonyms": [
        "glycemie",
        "glucose",
        "sucre"
      ],
      "ranges": [
        {
          "low": 0.7,
          "high": 1.1,
          "criticalLow": 0.4,
          "criticalHigh": 5.0
        }
      ]
    },
    {
      "code": "HBA1C",
      "loinc": "4548-4",
      "fr": "Hémoglobine glyquée (HbA1c)",
      "en": "HbA1c",
      "ar": "الهيموغلوبين السكري",
      "section": "BIOCHIMIE",
      "tube": "EDTA",
      "specimen": "BLOOD",
      "unit": "%",
      "decimals": 1,
      "tat": 24,
      "synonyms": [
        "hba1c",
        "glyquee"
      ],
      "ranges": [
        {
          "low": 4.0,
          "high": 5.6,
          "text": "Diabétique : objectif habituel < 7 %"
        }
      ]
    },
    {
      "code": "UREE",
      "loinc": "3091-6",
      "fr": "Urée",
      "en": "Urea",
      "ar": "اليوريا",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "g/L",
      "decimals": 2,
      "tat": 4,
      "ranges": [
        {
          "low": 0.15,
          "high": 0.45,
          "criticalHigh": 2.0
        }
      ]
    },
    {
      "code": "CREAT",
      "loinc": "2160-0",
      "fr": "Créatinine",
      "en": "Creatinine",
      "ar": "الكرياتينين",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "mg/L",
      "decimals": 1,
      "deltaPct": 30,
      "tat": 4,
      "synonyms": [
        "creatininemie"
      ],
      "ranges": [
        {
          "sex": "M",
          "ageMinDays": 6570,
          "low": 7,
          "high": 13,
          "criticalHigh": 60
        },
        {
          "sex": "F",
          "ageMinDays": 6570,
          "low": 5,
          "high": 11,
          "criticalHigh": 60
        },
        {
          "ageMaxDays": 6569,
          "low": 3,
          "high": 10,
          "criticalHigh": 60
        }
      ]
    },
    {
      "code": "DFG",
      "loinc": "98979-8",
      "fr": "DFG estimé (CKD-EPI 2021)",
      "en": "eGFR (CKD-EPI 2021)",
      "ar": "معدل الترشيح الكبيبي",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "mL/min/1.73m²",
      "resultType": "CALCULATED",
      "formula": "CKD_EPI_2021",
      "decimals": 0,
      "tat": 4,
      "synonyms": [
        "clairance",
        "dfg"
      ],
      "ranges": [
        {
          "ageMinDays": 6570,
          "low": 90,
          "criticalLow": 15,
          "text": "Adulte uniquement"
        }
      ]
    },
    {
      "code": "AU",
      "loinc": "3084-1",
      "fr": "Acide urique",
      "en": "Uric acid",
      "ar": "حمض البوليك",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "mg/L",
      "decimals": 1,
      "tat": 24,
      "ranges": [
        {
          "sex": "M",
          "low": 35,
          "high": 72
        },
        {
          "sex": "F",
          "low": 26,
          "high": 60
        }
      ]
    },
    {
      "code": "NA",
      "loinc": "2951-2",
      "fr": "Sodium (Na+)",
      "en": "Sodium",
      "ar": "الصوديوم",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "mmol/L",
      "decimals": 0,
      "tat": 4,
      "ranges": [
        {
          "low": 135,
          "high": 145,
          "criticalLow": 120,
          "criticalHigh": 160
        }
      ]
    },
    {
      "code": "K",
      "loinc": "2823-3",
      "fr": "Potassium (K+)",
      "en": "Potassium",
      "ar": "البوتاسيوم",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "mmol/L",
      "decimals": 1,
      "tat": 4,
      "synonyms": [
        "kaliemie"
      ],
      "ranges": [
        {
          "low": 3.5,
          "high": 5.0,
          "criticalLow": 2.5,
          "criticalHigh": 6.5
        }
      ]
    },
    {
      "code": "CL",
      "loinc": "2075-0",
      "fr": "Chlore (Cl-)",
      "en": "Chloride",
      "ar": "الكلور",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "mmol/L",
      "decimals": 0,
      "tat": 4,
      "ranges": [
        {
          "low": 98,
          "high": 107
        }
      ]
    },
    {
      "code": "CA",
      "loinc": "17861-6",
      "fr": "Calcium",
      "en": "Calcium",
      "ar": "الكالسيوم",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "mg/L",
      "decimals": 0,
      "tat": 24,
      "synonyms": [
        "calcemie"
      ],
      "ranges": [
        {
          "low": 86,
          "high": 102,
          "criticalLow": 65,
          "criticalHigh": 130
        }
      ]
    },
    {
      "code": "CT",
      "loinc": "2093-3",
      "fr": "Cholestérol total",
      "en": "Total cholesterol",
      "ar": "الكولسترول الكلي",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "g/L",
      "decimals": 2,
      "fasting": true,
      "tat": 24,
      "synonyms": [
        "cholesterol"
      ],
      "ranges": [
        {
          "high": 2.0
        }
      ]
    },
    {
      "code": "HDL",
      "loinc": "2085-9",
      "fr": "HDL-cholestérol",
      "en": "HDL cholesterol",
      "ar": "الكولسترول الجيد",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "g/L",
      "decimals": 2,
      "fasting": true,
      "tat": 24,
      "ranges": [
        {
          "sex": "M",
          "low": 0.4
        },
        {
          "sex": "F",
          "low": 0.5
        }
      ]
    },
    {
      "code": "TG",
      "loinc": "2571-8",
      "fr": "Triglycérides",
      "en": "Triglycerides",
      "ar": "الدهون الثلاثية",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "g/L",
      "decimals": 2,
      "fasting": true,
      "tat": 24,
      "synonyms": [
        "triglycerides"
      ],
      "ranges": [
        {
          "high": 1.5,
          "criticalHigh": 10
        }
      ]
    },
    {
      "code": "LDL",
      "loinc": "13457-7",
      "fr": "LDL-cholestérol (Friedewald)",
      "en": "LDL cholesterol (calculated)",
      "ar": "الكولسترول الضار",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "g/L",
      "resultType": "CALCULATED",
      "formula": "FRIEDEWALD",
      "decimals": 2,
      "fasting": true,
      "tat": 24,
      "ranges": [
        {
          "high": 1.6,
          "text": "Non calculable si TG > 3,4 g/L"
        }
      ]
    },
    {
      "code": "ASAT",
      "loinc": "1920-8",
      "fr": "ASAT (TGO)",
      "en": "AST",
      "ar": "ASAT",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "UI/L",
      "decimals": 0,
      "tat": 24,
      "synonyms": [
        "tgo",
        "ast"
      ],
      "ranges": [
        {
          "sex": "M",
          "high": 40
        },
        {
          "sex": "F",
          "high": 35
        }
      ]
    },
    {
      "code": "ALAT",
      "loinc": "1742-6",
      "fr": "ALAT (TGP)",
      "en": "ALT",
      "ar": "ALAT",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "UI/L",
      "decimals": 0,
      "tat": 24,
      "synonyms": [
        "tgp",
        "alt"
      ],
      "ranges": [
        {
          "sex": "M",
          "high": 41
        },
        {
          "sex": "F",
          "high": 33
        }
      ]
    },
    {
      "code": "GGT",
      "loinc": "2324-2",
      "fr": "Gamma GT",
      "en": "GGT",
      "ar": "GGT",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "UI/L",
      "decimals": 0,
      "tat": 24,
      "ranges": [
        {
          "sex": "M",
          "low": 8,
          "high": 61
        },
        {
          "sex": "F",
          "low": 5,
          "high": 36
        }
      ]
    },
    {
      "code": "PAL",
      "loinc": "6768-6",
      "fr": "Phosphatases alcalines",
      "en": "Alkaline phosphatase",
      "ar": "الفوسفاتاز القلوي",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "UI/L",
      "decimals": 0,
      "tat": 24,
      "ranges": [
        {
          "ageMinDays": 6570,
          "low": 40,
          "high": 130
        }
      ]
    },
    {
      "code": "BILT",
      "loinc": "1975-2",
      "fr": "Bilirubine totale",
      "en": "Total bilirubin",
      "ar": "البيليروبين الكلي",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "mg/L",
      "decimals": 1,
      "tat": 24,
      "ranges": [
        {
          "high": 12,
          "criticalHigh": 150
        }
      ]
    },
    {
      "code": "BILD",
      "loinc": "1968-7",
      "fr": "Bilirubine directe",
      "en": "Direct bilirubin",
      "ar": "البيليروبين المباشر",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "mg/L",
      "decimals": 1,
      "tat": 24,
      "ranges": [
        {
          "high": 3
        }
      ]
    },
    {
      "code": "PROT",
      "loinc": "2885-2",
      "fr": "Protéines totales",
      "en": "Total protein",
      "ar": "البروتينات الكلية",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "g/L",
      "decimals": 0,
      "tat": 24,
      "ranges": [
        {
          "low": 64,
          "high": 83
        }
      ]
    },
    {
      "code": "ALB",
      "loinc": "1751-7",
      "fr": "Albumine",
      "en": "Albumin",
      "ar": "الألبومين",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "g/L",
      "decimals": 0,
      "tat": 24,
      "ranges": [
        {
          "low": 35,
          "high": 52
        }
      ]
    },
    {
      "code": "CRP",
      "loinc": "1988-5",
      "fr": "Protéine C réactive (CRP)",
      "en": "C-reactive protein",
      "ar": "البروتين المتفاعل C",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "mg/L",
      "decimals": 1,
      "tat": 4,
      "synonyms": [
        "crp"
      ],
      "ranges": [
        {
          "high": 6
        }
      ]
    },
    {
      "code": "FER",
      "loinc": "2498-4",
      "fr": "Fer sérique",
      "en": "Serum iron",
      "ar": "الحديد في المصل",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "µg/dL",
      "decimals": 0,
      "tat": 24,
      "ranges": [
        {
          "sex": "M",
          "low": 65,
          "high": 175
        },
        {
          "sex": "F",
          "low": 50,
          "high": 170
        }
      ]
    },
    {
      "code": "FERRITINE",
      "loinc": "2276-4",
      "fr": "Ferritine",
      "en": "Ferritin",
      "ar": "الفيريتين",
      "section": "BIOCHIMIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "ng/mL",
      "decimals": 0,
      "tat": 24,
      "ranges": [
        {
          "sex": "M",
          "low": 30,
          "high": 400
        },
        {
          "sex": "F",
          "low": 15,
          "high": 150
        }
      ]
    },
    {
      "code": "VITD",
      "loinc": "62292-8",
      "fr": "Vitamine D (25-OH)",
      "en": "Vitamin D (25-OH)",
      "ar": "فيتامين د",
      "section": "HORMONO",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "ng/mL",
      "decimals": 1,
      "tat": 48,
      "synonyms": [
        "vitamine d",
        "25 oh"
      ],
      "ranges": [
        {
          "low": 30,
          "high": 100,
          "text": "Insuffisance 10-30, carence < 10"
        }
      ]
    },
    {
      "code": "TSH",
      "loinc": "3016-3",
      "fr": "TSH",
      "en": "TSH",
      "ar": "TSH",
      "section": "HORMONO",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "mUI/L",
      "decimals": 2,
      "tat": 24,
      "synonyms": [
        "tsh us"
      ],
      "ranges": [
        {
          "low": 0.27,
          "high": 4.2
        }
      ]
    },
    {
      "code": "FT4",
      "loinc": "3024-7",
      "fr": "T4 libre",
      "en": "Free T4",
      "ar": "T4 الحر",
      "section": "HORMONO",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "pmol/L",
      "decimals": 1,
      "tat": 24,
      "synonyms": [
        "t4l",
        "ft4"
      ],
      "ranges": [
        {
          "low": 12,
          "high": 22
        }
      ]
    },
    {
      "code": "BHCG",
      "loinc": "21198-7",
      "fr": "β-hCG plasmatique",
      "en": "Beta hCG",
      "ar": "هرمون الحمل",
      "section": "HORMONO",
      "tube": "SEC",
      "specimen": "BLOOD",
      "unit": "UI/L",
      "decimals": 0,
      "tat": 4,
      "synonyms": [
        "test de grossesse",
        "bhcg"
      ],
      "ranges": [
        {
          "text": "Négatif < 5 UI/L"
        }
      ]
    },
    {
      "code": "HBS",
      "loinc": "5196-1",
      "fr": "Antigène HBs",
      "en": "HBs antigen",
      "ar": "مستضد التهاب الكبد B",
      "section": "SEROLOGIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "resultType": "CHOICE",
      "tat": 24,
      "synonyms": [
        "hepatite b",
        "aghbs"
      ],
      "choices": [
        {
          "value": "Négatif"
        },
        {
          "value": "Positif",
          "abnormal": true
        },
        {
          "value": "Douteux",
          "abnormal": true
        }
      ]
    },
    {
      "code": "HCV",
      "loinc": "16128-1",
      "fr": "Anticorps anti-VHC",
      "en": "Anti-HCV antibodies",
      "ar": "أجسام مضادة لالتهاب الكبد C",
      "section": "SEROLOGIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "resultType": "CHOICE",
      "tat": 24,
      "synonyms": [
        "hepatite c"
      ],
      "choices": [
        {
          "value": "Négatif"
        },
        {
          "value": "Positif",
          "abnormal": true
        },
        {
          "value": "Douteux",
          "abnormal": true
        }
      ]
    },
    {
      "code": "HIV",
      "loinc": "56888-1",
      "fr": "Sérologie VIH 1/2 (Ag/Ac)",
      "en": "HIV 1/2 Ag/Ab",
      "ar": "فحص فيروس نقص المناعة",
      "section": "SEROLOGIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "resultType": "CHOICE",
      "tat": 24,
      "synonyms": [
        "vih",
        "sida"
      ],
      "choices": [
        {
          "value": "Négatif"
        },
        {
          "value": "Positif",
          "abnormal": true
        },
        {
          "value": "Douteux",
          "abnormal": true
        }
      ]
    },
    {
      "code": "SYPH",
      "loinc": "20507-0",
      "fr": "Sérologie syphilitique (TPHA / VDRL)",
      "en": "Syphilis serology",
      "ar": "فحص الزهري",
      "section": "SEROLOGIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "resultType": "CHOICE",
      "tat": 24,
      "synonyms": [
        "tpha",
        "vdrl"
      ],
      "choices": [
        {
          "value": "Négatif"
        },
        {
          "value": "Positif",
          "abnormal": true
        }
      ]
    },
    {
      "code": "TOXO_IGG",
      "loinc": "8039-3",
      "fr": "Toxoplasmose IgG",
      "en": "Toxoplasma IgG",
      "ar": "داء المقوسات IgG",
      "section": "SEROLOGIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "resultType": "CHOICE",
      "tat": 48,
      "synonyms": [
        "toxoplasmose"
      ],
      "choices": [
        {
          "value": "Négatif (non immunisée)"
        },
        {
          "value": "Positif (immunisée)"
        },
        {
          "value": "Douteux",
          "abnormal": true
        }
      ]
    },
    {
      "code": "RUB_IGG",
      "loinc": "8014-6",
      "fr": "Rubéole IgG",
      "en": "Rubella IgG",
      "ar": "الحصبة الألمانية IgG",
      "section": "SEROLOGIE",
      "tube": "SEC",
      "specimen": "BLOOD",
      "resultType": "CHOICE",
      "tat": 48,
      "synonyms": [
        "rubeole"
      ],
      "choices": [
        {
          "value": "Négatif (non immunisée)"
        },
        {
          "value": "Positif (immunisée)"
        },
        {
          "value": "Douteux",
          "abnormal": true
        }
      ]
    },
    {
      "code": "PROTU24",
      "loinc": "2889-4",
      "fr": "Protéinurie des 24 heures",
      "en": "24h urine protein",
      "ar": "البروتين في بول 24 ساعة",
      "section": "URINES",
      "tube": "URINE_24H",
      "specimen": "URINE",
      "unit": "g/24h",
      "decimals": 2,
      "tat": 24,
      "ranges": [
        {
          "high": 0.15
        }
      ]
    },
    {
      "code": "ECBU",
      "loinc": "630-4",
      "fr": "ECBU (examen cytobactériologique des urines)",
      "en": "Urine culture",
      "ar": "فحص البول الخلوي والجرثومي",
      "section": "MICROBIO",
      "tube": "URINE",
      "specimen": "URINE",
      "resultType": "TEXT",
      "tat": 72,
      "synonyms": [
        "ecbu",
        "culture urinaire"
      ]
    }
  ],
  "panels": [
    {
      "code": "NFS",
      "fr": "Numération formule sanguine (NFS / FNS)",
      "en": "Complete blood count",
      "ar": "تعداد الدم الكامل",
      "section": "HEMATO",
      "synonyms": [
        "fns",
        "hemogramme",
        "cbc"
      ],
      "tests": [
        "HB",
        "HT",
        "GR",
        "VGM",
        "TCMH",
        "CCMH",
        "GB",
        "PNN",
        "LYM",
        "MONO",
        "EOS",
        "BASO",
        "PLQ"
      ]
    },
    {
      "code": "BILAN_LIPIDIQUE",
      "fr": "Bilan lipidique",
      "en": "Lipid panel",
      "ar": "فحص الدهون",
      "section": "BIOCHIMIE",
      "synonyms": [
        "eal",
        "lipides"
      ],
      "tests": [
        "CT",
        "HDL",
        "TG",
        "LDL"
      ]
    },
    {
      "code": "BILAN_RENAL",
      "fr": "Bilan rénal (urée, créatinine, DFG)",
      "en": "Renal panel",
      "ar": "وظائف الكلى",
      "section": "BIOCHIMIE",
      "synonyms": [
        "fonction renale"
      ],
      "tests": [
        "UREE",
        "CREAT",
        "DFG"
      ]
    },
    {
      "code": "IONOGRAMME",
      "fr": "Ionogramme sanguin",
      "en": "Electrolytes",
      "ar": "الشوارد",
      "section": "BIOCHIMIE",
      "synonyms": [
        "iono"
      ],
      "tests": [
        "NA",
        "K",
        "CL"
      ]
    },
    {
      "code": "BILAN_HEPATIQUE",
      "fr": "Bilan hépatique",
      "en": "Liver panel",
      "ar": "وظائف الكبد",
      "section": "BIOCHIMIE",
      "synonyms": [
        "transaminases",
        "fonction hepatique"
      ],
      "tests": [
        "ASAT",
        "ALAT",
        "GGT",
        "PAL",
        "BILT",
        "BILD"
      ]
    },
    {
      "code": "BILAN_THYROIDIEN",
      "fr": "Bilan thyroïdien (TSH, T4L)",
      "en": "Thyroid panel",
      "ar": "وظائف الغدة الدرقية",
      "section": "HORMONO",
      "synonyms": [
        "thyroide"
      ],
      "tests": [
        "TSH",
        "FT4"
      ]
    },
    {
      "code": "BILAN_HEMOSTASE",
      "fr": "Bilan d'hémostase (TP, INR, TCA, fibrinogène)",
      "en": "Coagulation panel",
      "ar": "فحص التخثر",
      "section": "COAG",
      "synonyms": [
        "crase",
        "coagulation"
      ],
      "tests": [
        "TP",
        "INR",
        "TCA",
        "FIB"
      ]
    },
    {
      "code": "BILAN_MARTIAL",
      "fr": "Bilan martial (fer, ferritine)",
      "en": "Iron panel",
      "ar": "فحص الحديد",
      "section": "BIOCHIMIE",
      "synonyms": [
        "fer"
      ],
      "tests": [
        "FER",
        "FERRITINE"
      ]
    },
    {
      "code": "BILAN_GLYCEMIQUE",
      "fr": "Bilan glycémique (glycémie à jeun, HbA1c)",
      "en": "Glycemic panel",
      "ar": "فحص السكري",
      "section": "BIOCHIMIE",
      "synonyms": [
        "diabete"
      ],
      "tests": [
        "GLY",
        "HBA1C"
      ]
    },
    {
      "code": "SEROLOGIES_PRENATALES",
      "fr": "Bilan prénatal (sérologies + groupage)",
      "en": "Prenatal panel",
      "ar": "تحاليل ما قبل الولادة",
      "section": "SEROLOGIE",
      "synonyms": [
        "bilan grossesse",
        "prenatal"
      ],
      "tests": [
        "GROUPAGE",
        "TOXO_IGG",
        "RUB_IGG",
        "HBS",
        "HIV",
        "SYPH"
      ]
    }
  ]
};
