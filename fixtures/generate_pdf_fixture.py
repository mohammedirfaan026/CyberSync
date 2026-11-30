"""Generate the text-PDF conference registration fixture using PyMuPDF."""

from pathlib import Path
import pymupdf

FIXTURES_DIR = Path(__file__).resolve().parent


def build_pdf() -> Path:
    txt_path = FIXTURES_DIR / "hospital_oncology_registration.txt"
    pdf_path = FIXTURES_DIR / "hospital_oncology_registration.pdf"
    lines = txt_path.read_text(encoding="utf-8").splitlines()

    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    y = 60
    page.insert_text((50, y), "PharmaLead Conference Capture Attachment", fontsize=14)
    y += 28
    for line in lines:
        page.insert_text((50, y), line, fontsize=10.5)
        y += 18
    doc.save(pdf_path)
    doc.close()
    return pdf_path


if __name__ == "__main__":
    out = build_pdf()
    print(f"Generated PDF fixture at: {out}")
