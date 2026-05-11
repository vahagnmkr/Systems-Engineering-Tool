#!/usr/bin/env python3
import io
import sys
import zipfile
import xml.etree.ElementTree as ET

WORD_NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}


def extract_docx(data: bytes) -> str:
    paragraphs: list[str] = []
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        xml_names = [
            name
            for name in archive.namelist()
            if name == "word/document.xml"
            or name.startswith("word/header")
            or name.startswith("word/footer")
            or name == "word/footnotes.xml"
            or name == "word/endnotes.xml"
        ]

        for name in xml_names:
            root = ET.fromstring(archive.read(name))
            for paragraph in root.findall(".//w:p", WORD_NS):
                parts: list[str] = []
                for node in paragraph.iter():
                    if node.tag == f"{{{WORD_NS['w']}}}t" and node.text:
                        parts.append(node.text)
                    elif node.tag == f"{{{WORD_NS['w']}}}tab":
                        parts.append("\t")
                    elif node.tag in {f"{{{WORD_NS['w']}}}br", f"{{{WORD_NS['w']}}}cr"}:
                        parts.append("\n")

                text = "".join(parts).strip()
                if text:
                    paragraphs.append(text)

    return "\n\n".join(paragraphs)


def extract_pdf(data: bytes) -> str:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    pages: list[str] = []
    for page in reader.pages:
        text = (page.extract_text() or "").strip()
        if text:
            pages.append(text)
    return "\n\n".join(pages)


def main() -> int:
    if len(sys.argv) < 2:
        return 2

    fmt = sys.argv[1].lower()
    data = sys.stdin.buffer.read()

    if fmt == "docx":
        sys.stdout.write(extract_docx(data))
        return 0
    if fmt == "pdf":
        sys.stdout.write(extract_pdf(data))
        return 0
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
