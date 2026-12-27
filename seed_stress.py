#!/usr/bin/env python3
"""
Données de test : 5 médecins et 100 patients fictifs.

    python seed_stress.py                  base de l'application (OPHTALMO_DB_PATH, sinon ./ophtalmo.db)
    python seed_stress.py --patients 20
    python seed_stress.py --yes            accepte une base qui contient déjà des patients

Crée le schéma s'il manque, chiffre les données comme l'application, et n'écrit rien
en cas d'erreur. Refuse PostgreSQL et un serveur en production (SESSION_COOKIE_SECURE=1).
"""
import argparse, json, os, random, secrets, sqlite3, sys, datetime
from werkzeug.security import generate_password_hash

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

random.seed(42)

# ─── MÉDECINS ──────────────────────────────────────────────────────────────────
MEDECINS = [
    ("U001", "dr.martin",   "Martin",   "Jean"),
    ("U005", "dr.dupont",   "Dupont",   "Sophie"),
    ("U006", "dr.bernard",  "Bernard",  "Pierre"),
    ("U007", "dr.petit",    "Petit",    "Marie"),
    ("U008", "dr.moreau",   "Moreau",   "Luc"),
]

# ─── NOMS FRANÇAIS ─────────────────────────────────────────────────────────────
NOMS = [
    "Martin","Bernard","Dubois","Thomas","Robert","Richard","Petit","Durand",
    "Leroy","Moreau","Simon","Laurent","Lefebvre","Michel","Garcia","David",
    "Bertrand","Roux","Vincent","Fournier","Morel","Girard","Andre","Lefevre",
    "Mercier","Dupont","Lambert","Bonnet","François","Martinez","Clement",
    "Gauthier","Henry","Rousseau","Blanc","Guerin","Muller","Perrin","Renard",
    "Chevalier","Leclerc","Gaillard","Noel","Faure","Robin","Masson","Lemaire",
    "Perez","Brun","Mallet","Arnaud","Aubert","Giraud","Lucas","Boyer",
]

PRENOMS_M = [
    "Jean","Pierre","Michel","Philippe","Andre","Claude","Jacques","Alain",
    "Pascal","Christophe","Nicolas","Antoine","Thomas","Lucas","Hugo",
    "Mathieu","Alexandre","Julien","Sebastien","Laurent","Olivier","Romain",
    "Xavier","Patrick","Daniel","François","Frederic","Marc","Benoit","Eric",
]

PRENOMS_F = [
    "Marie","Nathalie","Isabelle","Sophie","Christine","Sylvie","Catherine",
    "Sandrine","Stephanie","Valerie","Caroline","Emilie","Laurence","Veronique",
    "Martine","Julie","Clara","Emma","Lucie","Alice","Camille","Manon","Laura",
    "Celine","Agnes","Anne","Brigitte","Monique","Francoise","Helene",
]

# ─── DONNÉES MÉDICALES ─────────────────────────────────────────────────────────
ANTECEDENTS_POOL = [
    ["Glaucome chronique angle ouvert"],
    ["Myopie forte (-6D)"],
    ["DMLA exsudative OG"],
    ["Cataracte nucléaire bilatérale"],
    ["Rétinopathie diabétique non proliférante"],
    ["Astigmatisme mixte"],
    ["Hypermétropie forte (+4D)"],
    ["Presbytie"],
    ["Kératocône OD"],
    ["Uvéite antérieure chronique"],
    ["Décollement de rétine opéré OG"],
    ["Glaucome chronique", "Diabète type 2"],
    ["DMLA sèche", "HTA"],
    ["Cataracte opérée OD", "Glaucome suspect"],
    ["Myopie forte", "Astigmatisme"],
    ["Rétinopathie diabétique", "Diabète type 2"],
    ["Neuropathie optique ischémique"],
    ["Sécheresse oculaire sévère"],
    ["Chirurgie réfractive LASIK"],
    ["Amblyopie OG", "Strabisme"],
]

ALLERGIES_POOL = [
    [], [], [], [], [],
    ["Pénicilline"], ["AINS"], ["Corticoïdes topiques"],
    ["Atropine"], ["Fluorescéine"], ["Pénicilline","Aspirine"],
]

MOTIFS_POOL = [
    "Suivi glaucome", "Contrôle annuel", "Baisse d'acuité visuelle",
    "IVT anti-VEGF mensuelle", "Contrôle tension oculaire",
    "Renouvellement ordonnance", "Bilan orthoptique", "Consultation post-opératoire",
    "Urgence oculaire", "Fond d'oeil de dépistage", "Suivi DMLA",
    "Suivi rétinopathie diabétique", "Suivi kératocône", "Gêne visuelle floue",
    "Photopsies", "Corps flottants nouveaux", "Douleur oculaire",
]

DIAGNOSTICS_POOL = [
    "Glaucome angle ouvert stabilisé sous traitement",
    "DMLA exsudative active — indication IVT",
    "Rétinopathie diabétique non proliférante modérée",
    "Cataracte nucléaire grade II — surveillance",
    "Myopie stable, correction à renouveler",
    "Acuité stable, pas de modification thérapeutique",
    "Amélioration sous traitement local",
    "Kératocône évolutif — indication cross-linking",
    "Sécheresse oculaire sévère — syndrome de l'œil sec",
    "DMLA sèche — drusen confluents",
    "Glaucome normotensif — champ visuel stable",
    "Uvéite antérieure en rémission",
    "Hypertonie oculaire isolée à surveiller",
    "Neuropathie optique — bilan en cours",
    "Post-IVT — bonne réponse anatomique",
]

TRAITEMENTS_POOL = [
    "Timolol 0.5% x2/j OU bilatéral",
    "Ranibizumab 0.5mg IVT OG — prochain RDV J+30",
    "Dorzolamide/Timolol x2/j + Brinzolamide x3/j",
    "Bevacizumab 1.25mg IVT OD",
    "Renouvellement ordonnance lunettes — verres progressifs",
    "Larmes artificielles sans conservateurs x6/j",
    "Bimatoprost 0.01% x1/j soir",
    "Aflibercept 2mg IVT mensuel — protocole treat & extend",
    "Dexaméthasone collyre x4/j décroissance",
    "Vitamine A palmitate collyre x4/j",
    "Cyclopentolate 1% + Dexaméthasone — cycloplégique",
    "Poursuite traitement actuel, RDV dans 4 mois",
]

SEGMENTS_ANT = [
    "Cornée claire, chambre antérieure calme, cristallin clair",
    "Cornée claire, chambre antérieure profonde, cristallin légèrement opacifié",
    "Conjonctive légèrement hyperhémiée, cornée claire",
    "Cornée claire, CAP : Tyndall 1+, absence de précipités rétrocornéens",
    "Cornée claire, implant en bonne position",
    "Cornée légèrement ponctuée (kératite ponctuée superficielle)",
    "RAS segment antérieur",
]

# ─── HELPERS ───────────────────────────────────────────────────────────────────
def rnd_date(start_year=1945, end_year=1990):
    d = datetime.date(start_year, 1, 1) + datetime.timedelta(
        days=random.randint(0, (datetime.date(end_year, 12, 31) - datetime.date(start_year, 1, 1)).days)
    )
    return d.isoformat()

def rnd_past_date(days_back_max=1095):
    d = datetime.date.today() - datetime.timedelta(days=random.randint(7, days_back_max))
    return d.isoformat()

def rnd_iop():
    return str(random.randint(10, 28))

def rnd_av():
    choices = ["10/10", "9/10", "8/10", "7/10", "6/10", "5/10", "4/10", "3/10", "2/10", "1/10"]
    weights  = [20, 20, 18, 15, 10, 7, 4, 3, 2, 1]
    return random.choices(choices, weights=weights)[0]

def rnd_sph():
    v = round(random.uniform(-8.0, 4.0) * 4) / 4
    return f"{v:+.2f}" if v != 0 else "plan"

def rnd_cyl():
    v = round(random.uniform(-3.0, 0.0) * 4) / 4
    return f"{v:.2f}" if v != 0 else ""

def rnd_axe():
    return str(random.randint(0, 180))

def rnd_tel():
    return f"0{random.randint(6,7)} {random.randint(10,99):02d} {random.randint(10,99):02d} {random.randint(10,99):02d} {random.randint(10,99):02d}"

def next_patient_id(db):
    row = db.execute(
        "SELECT MAX(CAST(SUBSTR(id,2) AS INTEGER)) FROM patients WHERE id GLOB 'P[0-9]*'"
    ).fetchone()
    n = (row[0] or 0) + 1
    return f"P{n:03d}"

# ─── MAIN ──────────────────────────────────────────────────────────────────────
def main(argv=None):
    args = argparse.ArgumentParser(description="Ajoute des données de test fictives.")
    args.add_argument('--patients', type=int, default=100, help="nombre de patients (100 par défaut)")
    args.add_argument('--yes', action='store_true', help="continuer même si la base contient déjà des patients")
    args = args.parse_args(argv)

    if os.environ.get('SESSION_COOKIE_SECURE') == '1':
        sys.exit("Refusé : SESSION_COOKIE_SECURE=1, ce serveur semble être en production.")
    if not os.environ.get('FIELD_ENCRYPTION_KEY'):
        sys.exit("FIELD_ENCRYPTION_KEY manque : définissez-la dans .env, la même que pour l'application.")

    # Importés ici : ils lisent les variables d'environnement au chargement.
    from flask import Flask
    from database import connection, init_db
    from security_utils import encrypt_field, encrypt_patient_fields
    if connection._USE_PG:
        sys.exit("Refusé : ce script n'écrit que dans une base SQLite locale.")

    init_db(Flask(__name__))          # crée ou met à jour le schéma, sans toucher aux données
    path = connection.DB_PATH
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    print(f"Base : {path}")

    before = db.execute("SELECT COUNT(*) FROM patients").fetchone()[0]
    if before > 10 and not args.yes:  # une base neuve contient quelques patients de démonstration
        db.close()
        sys.exit(f"Cette base contient déjà {before} patients. Relancez avec --yes pour en ajouter.")
    try:
        _fill(db, args.patients, encrypt_field, encrypt_patient_fields)
        db.commit()
    except Exception:
        db.rollback()                 # tout ou rien
        raise
    finally:
        db.close()


def _fill(db, nb_patients, encrypt_field, encrypt_patient_fields):
    # ── 1. Médecins ──────────────────────────────────────────────────────────
    password, created, medecin_ids = secrets.token_urlsafe(12) + 'aA1!', [], []
    for uid, username, nom, prenom in MEDECINS:
        row = db.execute("SELECT id FROM users WHERE username=? OR id=?", (username, uid)).fetchone()
        if not row:
            code = db.execute("SELECT MAX(CAST(SUBSTR(medecin_code,2) AS INTEGER)) FROM users WHERE medecin_code GLOB 'M[0-9]*'").fetchone()[0] or 0
            db.execute(
                "INSERT INTO users (id,username,password_hash,role,nom,prenom,status,medecin_code) VALUES (?,?,?,?,?,?,?,?)",
                (uid, username, generate_password_hash(password), "medecin", nom, prenom, "active", f"M{code + 1:03d}")
            )
            created.append(username)
        medecin_ids.append(row['id'] if row else uid)
    print(f"  {len(created)} médecins ajoutés")

    # ── 2. Patients ──────────────────────────────────────────────────────────
    patient_ids = []
    for _ in range(nb_patients):
        sexe       = random.choice(["M", "F"])
        prenom     = random.choice(PRENOMS_M if sexe == "M" else PRENOMS_F)
        nom        = random.choice(NOMS)
        ddn        = rnd_date(1940, 1990)
        pii        = encrypt_patient_fields({
            "nom": nom, "prenom": prenom, "ddn": ddn, "telephone": rnd_tel(),
            "email": f"{prenom.lower()}.{nom.lower()}{random.randint(1,99)}@example.com",
        })
        medecin_id = random.choice(medecin_ids)
        pid        = next_patient_id(db)
        db.execute(
            "INSERT INTO patients (id,nom,prenom,ddn,sexe,telephone,email,antecedents,allergies,medecin_id,birth_year) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (pid, pii["nom"], pii["prenom"], pii["ddn"], sexe, pii["telephone"], pii["email"],
             json.dumps(random.choice(ANTECEDENTS_POOL)), json.dumps(random.choice(ALLERGIES_POOL)), medecin_id, int(ddn[:4]))
        )
        patient_ids.append((pid, medecin_id))
    print(f"  {nb_patients} patients ajoutés")
    names = dict(zip(medecin_ids, (m[2] for m in MEDECINS)))

    # ── 3. Historique (1-4 consultations par patient) ─────────────────────────
    nb_hist = 0
    for pid, medecin_id in patient_ids:
        nom_medecin = names[medecin_id]
        n_consults = random.randint(1, 4)
        dates = sorted([rnd_past_date(900) for _ in range(n_consults)])
        for date in dates:
            hid = "H" + hex(random.randint(0, 0xFFFFFF))[2:].upper().zfill(6)
            has_refraction = random.random() < 0.6
            db.execute(
                "INSERT OR IGNORE INTO historique "
                "(id,patient_id,date,motif,diagnostic,traitement,"
                "tension_od,tension_og,acuite_od,acuite_og,"
                "refraction_od_sph,refraction_od_cyl,refraction_od_axe,"
                "refraction_og_sph,refraction_og_cyl,refraction_og_axe,"
                "segment_ant,notes,medecin) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (hid, pid, date,
                 encrypt_field(random.choice(MOTIFS_POOL)),
                 encrypt_field(random.choice(DIAGNOSTICS_POOL)),
                 encrypt_field(random.choice(TRAITEMENTS_POOL)),
                 rnd_iop(), rnd_iop(),
                 rnd_av(), rnd_av(),
                 rnd_sph() if has_refraction else "",
                 rnd_cyl() if has_refraction else "",
                 rnd_axe() if has_refraction else "",
                 rnd_sph() if has_refraction else "",
                 rnd_cyl() if has_refraction else "",
                 rnd_axe() if has_refraction else "",
                 encrypt_field(random.choice(SEGMENTS_ANT)) if random.random() < 0.5 else "",
                 "",
                 nom_medecin)
            )
            nb_hist += 1

    print(f"  {nb_hist} consultations ajoutées")

    # ── 4. RDV (0-3 par patient) ──────────────────────────────────────────────
    nb_rdv = 0
    rdv_types = ["Consultation", "Suivi glaucome", "IVT anti-VEGF", "OCT de contrôle",
                 "Champ visuel", "Fond d'oeil", "Post-opératoire", "Urgence oculaire"]
    statuts = ["programmé", "confirmé", "programmé", "confirmé", "en_attente"]
    heures  = ["08:30","09:00","09:30","10:00","10:30","11:00","11:30","14:00","14:30","15:00","15:30","16:00","16:30"]

    for pid, medecin_id in patient_ids:
        nom_medecin = names[medecin_id]
        n_rdv = random.randint(0, 3)
        for _ in range(n_rdv):
            rid = "RDV" + hex(random.randint(0, 0xFFFFFF))[2:].upper().zfill(6)
            future_days = random.randint(-60, 180)
            date = (datetime.date.today() + datetime.timedelta(days=future_days)).isoformat()
            urgent = 1 if random.random() < 0.05 else 0
            statut = "en_attente" if urgent else random.choice(statuts)
            db.execute(
                "INSERT OR IGNORE INTO rdv "
                "(id,patient_id,date,heure,type,statut,medecin,medecin_id,notes,urgent,demande_par) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (rid, pid, date, random.choice(heures),
                 random.choice(rdv_types), statut, nom_medecin, medecin_id,
                 "", urgent, "medecin")
            )
            nb_rdv += 1

    print(f"  {nb_rdv} rendez-vous ajoutés")

    print("\nPatients par médecin")
    for mid in medecin_ids:
        n = db.execute("SELECT COUNT(*) FROM patients WHERE medecin_id=?", (mid,)).fetchone()[0]
        print(f"  {names[mid]:12s} {n}")
    if created:
        print(f"\nMot de passe des médecins ajoutés ({', '.join(created)}) : {password}")


if __name__ == "__main__":
    main()
