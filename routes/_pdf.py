"""
routes/_pdf.py: the paper side of the application (prescriptions, patient summary).

One sober A4 sheet: letterhead (practice, doctor, date), title, patient line, content,
signature box, numbered pages. Fonts are the interface's Geist, cut to Latin letters.
"""
import datetime, io, os, re
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import HRFlowable, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from security_utils import decrypt_field

TONUS_ELEVE = 21  # mmHg, same limit as the screens
_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fonts')
pdfmetrics.registerFont(TTFont('Geist', os.path.join(_DIR, 'Geist-Regular.ttf')))
pdfmetrics.registerFont(TTFont('Geist-Bold', os.path.join(_DIR, 'Geist-SemiBold.ttf')))
pdfmetrics.registerFontFamily('Geist', normal='Geist', bold='Geist-Bold', italic='Geist', boldItalic='Geist-Bold')

INK, GREY, LINE = colors.HexColor('#17191d'), colors.HexColor('#59606b'), colors.HexColor('#c9cdd4')
WIDTH = A4[0] - 40 * mm


def _style(name, size=10.5, lead=1.45, **kw):
    return ParagraphStyle(name, fontName=kw.pop('fontName', 'Geist'), fontSize=size, leading=size * lead,
                          textColor=kw.pop('textColor', INK), **kw)


BODY  = _style('body')
RIGHT = _style('right', alignment=TA_RIGHT)
SMALL = _style('small', 9, textColor=GREY)
TITLE = _style('title', 16, 1.25, fontName='Geist-Bold', spaceBefore=18, spaceAfter=3)
HEAD  = _style('head', 11.5, 1.3, fontName='Geist-Bold', spaceBefore=16, spaceAfter=5, keepWithNext=1)


# ─── Text helpers: everything that comes from the database goes through txt() ──

def txt(v) -> str:
    """Escape for ReportLab's mini-markup; line breaks are kept."""
    return escape(str(v if v is not None else '').strip()).replace('\n', '<br/>')


def num(v) -> str:
    """'-0.50' → '−0,50' (decimal comma, real minus sign)."""
    s = str(v if v is not None else '').strip()
    if s.startswith('-'):
        s = '−' + s[1:]
    return ''.join(',' if c == '.' and 0 < i < len(s) - 1 and s[i - 1].isdigit() and s[i + 1].isdigit() else c
                   for i, c in enumerate(s))


def dose(v) -> str:
    """'0.5mg' → '0,5 mg'"""
    return re.sub(r'(\d)\s*(mg|µg|ml)\b', r'\1 \2', num(v), flags=re.I)


def date_fr(v) -> str:
    try:
        return datetime.date.fromisoformat(str(v or '')[:10]).strftime('%d/%m/%Y')
    except ValueError:
        return str(v or '')


def age(ddn):
    try:
        d, t = datetime.date.fromisoformat(str(ddn or '')[:10]), datetime.date.today()
    except ValueError:
        return None
    return t.year - d.year - ((t.month, t.day) < (d.month, d.day))


def doctor_label(name) -> str:
    n = str(name or '').strip()
    for prefix in ('Dr.', 'Dr ', 'dr.', 'dr '):
        if n.startswith(prefix):
            n = n[len(prefix):].strip()
    return f"Dr {n}" if n else ''


def doctor_identity(db, name, viewer):
    """(label, practice) of the doctor who signed. Records only keep the family name: the
    full name and the practice are added only when exactly one doctor can be meant."""
    key  = doctor_label(name).lower()
    docs = [viewer] if viewer and viewer['role'] == 'medecin' else []
    docs += [dict(r) for r in db.execute("SELECT id, nom, prenom, organisation FROM users WHERE role='medecin'")]
    found = {}
    for d in docs:
        nom, prenom = decrypt_field(d['nom'] or ''), decrypt_field(d['prenom'] or '')
        if not key or key in (doctor_label(nom).lower(), doctor_label(f'{prenom} {nom}').lower()):
            found[d['id']] = (doctor_label(f'{prenom} {nom}'), d['organisation'] or '')
        if not key:
            break
    return next(iter(found.values())) if len(found) == 1 else (doctor_label(name), '')


# ─── Blocks ───────────────────────────────────────────────────────────────────

def table(rows, widths, header=True):
    """Plain ruled table. Cells are already escaped markup; widths are shares of the page."""
    head = _style('th', 9.5, textColor=GREY)
    total = sum(widths)
    t = Table([[Paragraph(c or ('' if header and i == 0 else '–'), head if header and i == 0 else BODY) for c in r] for i, r in enumerate(rows)],
              colWidths=[WIDTH * w / total for w in widths], repeatRows=1 if header else 0)
    t.setStyle(TableStyle([
        ('LINEBELOW', (0, 0), (-1, -1), 0.5, LINE), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (0, -1), 0), ('LEFTPADDING', (1, 0), (-1, -1), 6), ('RIGHTPADDING', (0, 0), (-1, -1), 6),
        ('TOPPADDING', (0, 0), (-1, -1), 4), ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
    ] + ([('LINEBELOW', (0, 0), (-1, 0), 0.8, INK)] if header else [])))
    return t


def signature(doctor):
    box = Table([[Paragraph(f"Signature et cachet<br/>{txt(doctor)}", SMALL)]], colWidths=[72 * mm], rowHeights=[34 * mm], hAlign='RIGHT')
    box.setStyle(TableStyle([('BOX', (0, 0), (-1, -1), 0.6, LINE), ('VALIGN', (0, 0), (-1, -1), 'TOP')]))
    return KeepTogether([Spacer(1, 12 * mm), box])


class _Pages(Canvas):
    """Writes 'Page 1 sur 3' once the number of pages is known."""
    footer = ''

    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self._saved = []

    def showPage(self):
        self._saved.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        for i, state in enumerate(self._saved, start=1):
            self.__dict__.update(state)
            self.setStrokeColor(LINE); self.setLineWidth(0.5); self.line(20 * mm, 16 * mm, A4[0] - 20 * mm, 16 * mm)
            self.setFont('Geist', 8.5); self.setFillColor(GREY)
            self.drawString(20 * mm, 11.5 * mm, self.footer)
            self.drawRightString(A4[0] - 20 * mm, 11.5 * mm, f"Page {i} sur {len(self._saved)}")
            super().showPage()
        super().save()


def build(title, patient, doctor, practice, date, blocks, footer=''):
    """Return the PDF bytes. `patient` is a decrypted patient dict."""
    name = f"{patient.get('prenom') or ''} {patient.get('nom') or ''}".strip()
    years, born = age(patient.get('ddn')), date_fr(patient.get('ddn'))
    who = ', '.join(filter(None, [
        f"<b>{txt(name)}</b>", f"{years} ans" if years is not None else '',
        f"{'née' if patient.get('sexe') == 'F' else 'né'} le {txt(born)}" if born else '']))
    left = f"<b>{txt(practice or 'Cabinet d’ophtalmologie')}</b><br/>{txt(doctor)}<br/>Ophtalmologie"
    top = Table([[Paragraph(left, BODY), Paragraph(f"Le {txt(date_fr(date))}", RIGHT)]], colWidths=[WIDTH * .65, WIDTH * .35])
    top.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'TOP'), ('LEFTPADDING', (0, 0), (-1, -1), 0),
                             ('RIGHTPADDING', (0, 0), (-1, -1), 0), ('BOTTOMPADDING', (0, 0), (-1, -1), 8)]))
    flow = [top, HRFlowable(width='100%', thickness=0.8, color=INK, spaceBefore=0, spaceAfter=0),
            Paragraph(txt(title), TITLE), Paragraph(who, BODY), Spacer(1, 6 * mm), *blocks]
    buf = io.BytesIO()
    pages = type('Pages', (_Pages,), {'footer': footer})
    SimpleDocTemplate(buf, pagesize=A4, leftMargin=20 * mm - 6, rightMargin=20 * mm - 6,  # the frame adds 6 pt
                      topMargin=18 * mm, bottomMargin=24 * mm,
                      title=f"{title}, {name}", author=doctor or 'OphtalmoScan').build(flow, canvasmaker=pages)
    return buf.getvalue()
