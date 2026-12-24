"""Prepares the QUP_10000 package for the first load into the question bank.

    python scripts/prepare-question-bank.py <package folder> <output folder>

Writes, per exam, a taxonomy file (admin > taxonomy version > "إضافة شجرة جاهزة")
and a question file (admin > "استيراد الأسئلة"), plus notes for the reviewers.
The output holds answer keys: keep it outside the repository.

What is loaded and why, and how 1,535 skill labels became these skills:
docs/superpowers/plans/2026-12-24-question-bank-loading.md. The weights are the
package's own question shares, a starting point the admin may edit.
Standard library only; nothing is guessed: an unmapped question stops the run.
"""

import csv
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

TEMPLATE_MARK = ".X."  # generated from a template with changed numbers
LISTENING = "Listening Comprehension"  # needs audio that does not exist yet
GEOMETRY = "الهندسة"  # needs its figures, hence image storage
IMPORT_MAX_ROWS = 1000
IMPORT_MAX_BYTES = 2 * 1024 * 1024
SKILL_WEIGHT_SCALE = 10  # a domain's skills share 10 by question count
LONG_DECIMAL = re.compile(r"\d\.\d{5,}")
PROGRAM_NOTATION = re.compile(r"\b(?:floor|min|max)\(")
# Question lines the package reuses that a blind solve of 240 questions found unclear:
# they point at something the question does not say, or have more than one right answer.
UNCLEAR_LINES = (
    "عن البديل الآخر",
    "المذكورة في الإجابة",
    "بينه وبين تركيب آخر",
    "تعطل وظيفته الموصوفة",
    "أي تحويل أو تبادل للطاقة يفسر النتيجة",
    "الخطأ الذي ينبغي تصحيحه في تفسير هذه الحالة",
    "أي تفسير يستبعده المثال",
    "أي حكم صحيح عن المادة أو الطاقة",
    "أي عبارة صحيحة عن تغير سرعته",
    "ما العامل المباشر الذي يتيح الحركة",
    "أي معلم بنيوي تتوقعه",
)
# The package writes its Arabic questions with ٣ and their options with 3.
WESTERN_NUMBER = re.compile(r"(?<![A-Za-z0-9.])(?:\d+(?:\.\d+)?|\.\d+)(?![A-Za-z0-9])")
ARABIC_DIGITS = str.maketrans("0123456789.", "٠١٢٣٤٥٦٧٨٩٫")
SAME_BOTH_SIDES = re.compile(r"\s*الحساب: ([^=]+?) = \1\.(?=\s|$)")

OPTION_FIELDS = ("الخيار أ", "الخيار ب", "الخيار ج", "الخيار د")
ARABIC_EXAMS = ("GAT", "TAHSILI")

# Domain -> (code, weight). STEP listening (weight 20) joins when it has audio.
DOMAINS = {
    "GAT": {
        "الحساب": ("ARITHMETIC", 10),
        "الجبر": ("ALGEBRA", 10),
        "النسب والتناسب": ("RATIOS", 10),
        "الإحصاء والاحتمالات والتحليل الكمي": ("STATISTICS", 10),
        "الهندسة": ("GEOMETRY", 10),
        "التناظر اللفظي": ("ANALOGY", 10),
        "إكمال الجمل": ("COMPLETION", 10),
        "استيعاب المقروء": ("READING", 15),
        "الخطأ السياقي": ("CONTEXT", 10),
        "الارتباط والاختلاف": ("ODD", 5),
    },
    "TAHSILI": {
        "الرياضيات": ("MATH", 25),
        "الفيزياء": ("PHYSICS", 25),
        "الكيمياء": ("CHEMISTRY", 25),
        "الأحياء": ("BIOLOGY", 25),
    },
    "STEP": {
        "Reading Comprehension": ("READING", 40),
        "Grammatical Structure": ("GRAMMAR", 30),
        "Compositional Analysis": ("COMPOSITION", 10),
    },
}
DOMAIN_NAMES = {
    "الإحصاء والاحتمالات والتحليل الكمي": "الإحصاء والاحتمالات",
    "Reading Comprehension": "فهم المقروء",
    "Grammatical Structure": "التراكيب النحوية",
    "Compositional Analysis": "التحليل الكتابي",
}
EXAMS = {
    "القدرات العامة": "GAT",
    "التحصيلي العلمي": "TAHSILI",
    "STEP": "STEP",
}


def numbers(text):
    return [f"{int(n):02d}" for n in text.split()]


# Domain -> skills as (code, name, the package's numbers it gathers).
NUMBERED = {
    "الحساب": ("GAT.AR.", [
        ("NUMBERS", "العمليات على الأعداد", "1 2 5"),
        ("FRACTIONS", "الكسور العادية والعشرية", "3 4"),
        ("DIVISIBILITY", "القواسم والمضاعفات والبواقي", "6 8"),
        ("ESTIMATION", "التقدير والقياس وأنماط الأعداد", "7 9 10 11 12"),
    ]),
    "الجبر": ("GAT.AL.", [
        ("EQUATIONS", "المعادلات ونمذجة المسائل", "2 8"),
        ("EXPRESSIONS", "التعابير والتحليل والقوى", "1 6 9"),
        ("INEQUALITIES", "المتباينات والقيمة المطلقة", "5 7"),
        ("FUNCTIONS", "الدوال والمتتابعات", "3 4"),
    ]),
    "النسب والتناسب": ("GAT.RA.", [
        ("PERCENT", "الأسعار والنسبة المئوية", "3 8 9 14 24"),
        ("RATES", "المعدلات والسرعة والعمل", "4 5 7 10 13 17 18 20"),
        ("PROPORTION", "التناسب والمقياس والخلط", "1 2 11 12 15 25"),
        ("SHARES", "التوزيع والحصص", "6 16 19 21 22 23"),
    ]),
    "الإحصاء والاحتمالات والتحليل الكمي": ("GAT.ST.", [
        ("AVERAGES", "مقاييس النزعة والتشتت", "1 2 9 10 14"),
        ("CHARTS", "قراءة الجداول والرسوم", "3 11 15 16 21 23 24"),
        ("PROBABILITY", "الاحتمال", "4 5 6 7 8 17 18 19 22 25"),
        ("COUNTING", "العد والترتيب", "12 13 20"),
    ]),
    "الهندسة": ("GAT.GE.", [
        ("TRIANGLES", "المثلثات والتشابه", "2 6 13 15"),
        ("ANGLES", "الزوايا والمضلعات", "9 18 21 22"),
        ("QUADRILATERALS", "الأشكال الرباعية والإحداثيات", "1 4 7 10 19"),
        ("CIRCLE", "الدائرة", "3 14 17 23 25"),
        ("SOLIDS", "المجسمات", "5 8 11 12 16 20 24"),
    ]),
    "التناظر اللفظي": ("GAT.V.ANA.", [
        ("FUNCTION", "علاقات الوظيفة والمكان", "1 2 4 9 10 15 19 22 23"),
        ("MEANING", "علاقات المعنى واللغة", "11 12 13 18 20 25"),
        ("CLASS", "علاقات الجزء والتصنيف", "3 5 6 7 8 14 16 17 21 24"),
    ]),
    "Grammatical Structure": ("STEP.GR.", [
        ("TENSES", "أزمنة الأفعال", "1 2 3 4"),
        ("AGREEMENT", "المطابقة والمحددات وأدوات التعريف", "5 6 7 26"),
        ("CLAUSES", "جمل الوصل والجمل الاسمية", "8 9 20 28"),
        ("CONDITIONALS", "الشرط والأفعال الناقصة", "11 12"),
        ("VERBPATTERNS", "المبني للمجهول وأنماط الأفعال", "13 14 15 27"),
        ("COMPARISON", "المقارنة", "16 17 25"),
        ("PREPOSITIONS", "حروف الجر", "18 19"),
        ("PRONOUNS", "الضمائر", "21 22"),
        ("CONNECTORS", "الروابط وبناء الجملة", "10 23 24 29 30"),
    ]),
}

WHOLE_DOMAIN = {
    "إكمال الجمل": ("CLOZE", "إكمال الجمل"),
    "الخطأ السياقي": ("ERROR", "الخطأ السياقي"),
    "الارتباط والاختلاف": ("ODDWORD", "المفردة الشاذة"),
    "استيعاب المقروء": ("PASSAGE", "استيعاب المقروء"),
}

# Domain -> the package's topic -> (code, name).
BY_TOPIC = {
    "الرياضيات": {
        "تحليل الدوال": ("FUNCTIONS", "تحليل الدوال"),
        "متتابعات": ("SEQUENCES", "المتتابعات"),
        "هندسة تحليلية": ("ANALYTIC", "الهندسة التحليلية"),
        "لوغاريتمات وأسس": ("LOGS", "الأسس واللوغاريتمات"),
        "مصفوفات وتحويلات": ("MATRICES", "المصفوفات والتحويلات"),
        "حساب مثلثي": ("TRIG", "حساب المثلثات"),
        "تحليل معدل التغير": ("CHANGE", "معدل التغير"),
        "احتمالات وطرق عد": ("PROBABILITY", "الاحتمالات وطرق العد"),
        "الأعداد المركبة": ("COMPLEX", "الأعداد المركبة"),
        "متجهات المستوى": ("VECTORS", "المتجهات في المستوى"),
    },
    "الفيزياء": {
        "حركة خطية": ("MOTION", "الحركة الخطية"),
        "قوانين نيوتن": ("NEWTON", "قوانين نيوتن"),
        "طاقة ميكانيكية": ("ENERGY", "الطاقة الميكانيكية"),
        "دفع وزخم": ("MOMENTUM", "الدفع والزخم"),
        "دوائر تيار مستمر": ("CIRCUITS", "دوائر التيار المستمر"),
        "موجات": ("WAVES", "الموجات"),
        "حرارة وتحولات": ("HEAT", "الحرارة وتحولات المادة"),
        "بصريات هندسية": ("OPTICS", "البصريات الهندسية"),
        "كهرباء ومغناطيسية": ("ELECTROMAGNETISM", "الكهرباء والمغناطيسية"),
        "فيزياء حديثة": ("MODERN", "الفيزياء الحديثة"),
    },
    "الكيمياء": {
        "ذرات وأيونات": ("ATOMS", "الذرات والأيونات"),
        "أنواع الترابط": ("BONDS", "أنواع الروابط الكيميائية"),
        "حساب المول": ("MOLE", "حسابات المول"),
        "غازات مثالية": ("GASES", "الغازات المثالية"),
        "محاليل": ("SOLUTIONS", "المحاليل"),
        "اتزان كيميائي": ("EQUILIBRIUM", "الاتزان الكيميائي"),
        "أحماض وقواعد": ("ACIDS", "الأحماض والقواعد"),
        "دورية العناصر": ("PERIODIC", "الجدول الدوري وخواص العناصر"),
        "مجموعات عضوية": ("ORGANIC", "المجموعات العضوية"),
        "أكسدة واختزال": ("REDOX", "الأكسدة والاختزال"),
    },
    "الأحياء": {
        "بنية الخلية": ("CELL", "بنية الخلية"),
        "النقل عبر الأغشية": ("MEMBRANES", "النقل عبر الأغشية"),
        "أنسجة النبات": ("PLANTS", "أنسجة النبات"),
        "بيئة الجماعات": ("POPULATIONS", "بيئة الجماعات الحيوية"),
        "الوراثة": ("GENETICS", "الوراثة"),
        "انقسام خلوي": ("DIVISION", "الانقسام الخلوي"),
        "أجهزة جسم الإنسان": ("BODY", "أجهزة جسم الإنسان"),
        "دورات المادة والطاقة": ("CYCLES", "دورات المادة والطاقة"),
        "دراسة أنظمة حية": ("SYSTEMS", "دراسة الأنظمة الحية"),
        "التصنيف والتكيف": ("TAXONOMY", "التصنيف والتكيف"),
    },
    "Compositional Analysis": {
        "Sequence": ("SEQUENCE", "ترتيب الأفكار"),
        "Reference": ("REFERENCE", "الإحالة"),
        "Cohesion": ("COHESION", "الترابط بين الجمل"),
        "Main point": ("MAINPOINT", "الفكرة الرئيسة للفقرة"),
    },
}

# STEP reading: the package labels a question by its wording (passage type . question).
# Anything not listed asks for a detail stated in the passage.
READING_SKILLS = [
    ("PURPOSE", "الفكرة الرئيسة والغرض",
     "02.1 03.1 07.5 08.1 08.5 09.1 11.1 12.1 12.5 14.1 14.5 15.1 15.5 16.1 19.1 19.5 20.1"),
    ("INFERENCE", "الاستنتاج وتقييم الأدلة",
     "03.5 04.5 05.5 06.3 06.4 06.5 07.4 09.5 10.4 10.5 11.2 11.4 11.5 12.3 12.4 13.5 14.4 "
     "15.4 16.3 16.5 17.5 18.3 18.4 18.5 19.2 19.3 20.3 20.4 20.5"),
    ("DETAILS", "تحديد التفاصيل", ""),
]


def skill_of(row):
    """(code within the domain, name) of the skill a question measures."""
    category, label = row["category"], row["skill_id"]
    if category in WHOLE_DOMAIN:
        return WHOLE_DOMAIN[category]
    if category in BY_TOPIC:
        return BY_TOPIC[category][row["topic"]]
    if category == "Reading Comprehension":
        question = label.removeprefix("STEP.RC.")
        for code, name, labels in READING_SKILLS:
            if question in labels.split() or not labels:
                return code, name
    prefix, skills = NUMBERED[category]
    if label.startswith(prefix):
        number = label.removeprefix(prefix).split(".")[0]
        for code, name, gathered in skills:
            if number in numbers(gathered):
                return code, name
    raise SystemExit(f"{row['id']}: no skill for {label} ({category})")


def split_passage(row):
    """A reading question repeats its passage before the question's own line."""
    if not row["passage_id"]:
        return "", row["stem"]
    passage, _, question = row["stem"].rpartition("\n")
    if not passage:
        raise SystemExit(f"{row['id']}: no passage before the question")
    return passage.strip(), question.strip()


def arabic_numbers(text):
    def rewrite(match):
        number = match.group()
        return (f"0{number}" if number.startswith(".") else number).translate(ARABIC_DIGITS)

    return WESTERN_NUMBER.sub(rewrite, text)


def question_row(row, exam):
    passage, stem = split_passage(row)
    domain = DOMAINS[exam][row["category"]][0]
    question = {
        "رمز السؤال": row["id"],
        "القطعة": passage,
        "السؤال": stem,
        **{field: row[f"option_{key}"] for field, key in zip(OPTION_FIELDS, "ABCD")},
        "الإجابة الصحيحة": row["correct_key"],
        "رمز المهارة": f"{domain}.{skill_of(row)[0]}",
        "الشرح": SAME_BOTH_SIDES.sub("", row["explanation"]).strip(),
        "الصعوبة": row["difficulty"],
        "المصدر": f"QUP؛ مرجع المفهوم: {row['source_url']}",
    }
    if exam in ARABIC_EXAMS:
        for field in ("القطعة", "السؤال", *OPTION_FIELDS, "الشرح"):
            question[field] = arabic_numbers(question[field])
    if len({question[field] for field in OPTION_FIELDS}) != len(OPTION_FIELDS):
        raise SystemExit(f"{row['id']}: two options are equal once written alike")
    return question


def outline(rows, exam):
    """Every skill of the exam, geometry included, so the tree is complete from day one."""
    counts = defaultdict(Counter)
    names = {}
    for row in rows:
        code, name = skill_of(row)
        counts[row["category"]][code] += 1
        names[row["category"], code] = name
    domains = []
    for category, (domain, weight) in DOMAINS[exam].items():
        total = sum(counts[category].values())
        domains.append({
            "code": domain,
            "name": DOMAIN_NAMES.get(category, category),
            "weight": weight,
            "skills": [
                {
                    "code": f"{domain}.{code}",
                    "name": names[category, code],
                    "weight": round(SKILL_WEIGHT_SCALE * count / total, 2),
                }
                for code, count in counts[category].items()
            ],
        })
    return {"domains": domains}


def write_csv(path, rows):
    # The byte-order mark makes Excel read the Arabic; the importer drops it.
    with path.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def check_keys(rows):
    for row in rows:
        options = [row[f"option_{key}"].strip() for key in "ABCD"]
        if row[f"option_{row['correct_key']}"] != row["correct_value"]:
            raise SystemExit(f"{row['id']}: the key and the correct value disagree")
        if len(set(options)) != len(options) or not all(options):
            raise SystemExit(f"{row['id']}: empty or repeated options")
    passages = defaultdict(set)
    for row in rows:
        if row["passage_id"]:
            passages[row["passage_id"]].add(split_passage(row)[0])
    broken = [name for name, texts in passages.items() if len(texts) != 1]
    if broken:
        raise SystemExit(f"Passages with more than one text: {broken}")
    return len(passages)


def review_notes(rows, package):
    """What a reviewer should look at first, one line per reason."""
    loaded = {row["id"] for row in rows}
    notes = []
    for row in rows:
        if any(LONG_DECIMAL.search(row[f"option_{key}"]) for key in "ABCD"):
            notes.append((row["id"], "خيار فيه كسر عشري طويل: قرّبه أو اكتبه كسرًا", ""))
        if PROGRAM_NOTATION.search(row["explanation"]):
            notes.append((row["id"], "الشرح مكتوب بصيغة برمجية: اكتبه بالكلمات", ""))
        if any(line in row["stem"] for line in UNCLEAR_LINES):
            notes.append((row["id"], "صياغة متكررة غير واضحة: قد لا يُفهم المقصود أو يصح أكثر من خيار", ""))
    similar = package / "QUP_previous_similarity.csv"
    with similar.open(encoding="utf-8-sig", newline="") as file:
        for pair in csv.DictReader(file):
            if pair["id_1"] in loaded and pair["id_2"] in loaded:
                reason = f"صياغة قريبة ({float(pair['text_similarity']):.0%})"
                notes.append((pair["id_1"], reason, pair["id_2"]))
    return [
        {"رمز السؤال": code, "الملاحظة": note, "السؤال المشابه": other}
        for code, note, other in sorted(notes)
    ]


def main(package, output):
    everything = json.loads((package / "QUP_10000.json").read_text(encoding="utf-8"))
    written = [
        row for row in everything
        if TEMPLATE_MARK not in row["skill_id"] and row["category"] != LISTENING
    ]
    geometry = [row for row in written if row["category"] == GEOMETRY]
    text = [row for row in written if row["category"] != GEOMETRY]
    if any(row["asset_id"] for row in text):
        raise SystemExit("A text question points at a figure.")
    passages = check_keys(written)

    output.mkdir(parents=True, exist_ok=True)
    for exam_name, exam in EXAMS.items():
        of_exam = [row for row in written if row["exam"] == exam_name]
        tree = outline(of_exam, exam)
        (output / f"taxonomy-{exam}.json").write_text(
            json.dumps(tree, ensure_ascii=False, indent=2), encoding="utf-8")
        rows = [question_row(row, exam) for row in text if row["exam"] == exam_name]
        path = output / f"questions-{exam}.csv"
        write_csv(path, rows)
        size = path.stat().st_size
        if len(rows) > IMPORT_MAX_ROWS or size > IMPORT_MAX_BYTES:
            raise SystemExit(f"{path.name} is over the importer's limits")
        skills = sum(len(domain["skills"]) for domain in tree["domains"])
        print(f"{exam}: {len(rows)} questions, {len(tree['domains'])} domains, "
              f"{skills} skills, {size // 1024} KiB")

    with_figures = []
    for row in geometry:
        image = (package / "figures" / f"{row['asset_id']}.png").read_bytes()
        with_figures.append({
            **question_row(row, "GAT"),
            "الصورة": hashlib.sha256(image).hexdigest(),
            "وصف الصورة": f"رسم توضيحي للسؤال: {row['topic']}",
            "ملف الصورة": f"{row['asset_id']}.png",
        })
    write_csv(output / "later-geometry-GAT.csv", with_figures)
    notes = review_notes(text, package)
    write_csv(output / "review-notes.csv", notes)
    print(f"{passages} passages; {len(with_figures)} geometry questions kept apart; "
          f"{len(notes)} review notes")
    print(Counter(note["الملاحظة"].split("(")[0] for note in notes))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    sys.stdout.reconfigure(encoding="utf-8")
    main(Path(sys.argv[1]), Path(sys.argv[2]))
