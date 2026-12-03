"""
Phase 3b & 4: Build final knowledge database and Article-aware chunks for browser search.

Outputs to public/knowledge/:
- regulations.json
- articles.json
- tables.json
- references.json
- summaries.json
- chunks.json (Article-aware primary + paragraph sub-chunks for embedding)
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
PROCESSED_DIR = ROOT_DIR / "data" / "processed"
PUBLIC_KB_DIR = ROOT_DIR / "public" / "knowledge"

# Curated, verified knowledge strictly grounded in the 2026 official DKU PDFs.
# Every number, condition, and exception has been verified against data/processed/parsed_articles.json.
VERIFIED_KNOWLEDGE: dict[str, dict[str, Any]] = {
    "DKU-2-1-1-ARTICLE-33": {
        "summary": "출석해야 할 수업 시간 수의 3분의 1(원격수업은 접속시간 기준)을 초과하여 결석하면 해당 과목 시험 응시 자격이 없으며 과락(F) 처리됩니다.",
        "basis_paragraphs": ["제1항", "제2항"],
        "conditions": [
            "출석하여야 할 시간 수의 3분의 1(원격수업은 접속시간 기준) 초과 결석 시 시험 응시 불가 및 과락 처리"
        ],
        "exceptions": [
            "질병 및 그 밖의 부득이한 사정으로 인한 경우 총장의 승인을 얻어 예외로 할 수 있음 (유고결석 출석인정은 학칙 시행세칙 제12조의2 참조)"
        ],
        "keywords": ["결석", "출석", "과락", "F학점", "시험자격", "3분의 1", "원격수업"],
        "synonyms": ["수업 빠지기", "결석 F", "출석 미달", "몇 번 결석", "F 받나요", "출석일수 부족"],
        "example_questions": [
            "몇 번 결석하면 F를 받나요?",
            "수업을 얼마나 빠지면 과락 처리되나요?",
            "원격수업 결석 기준은 어떻게 되나요?"
        ],
    },
    "DKU-2-1-2-ARTICLE-12-2": {
        "summary": "부득이한 사유로 수업에 출석할 수 없는 경우 유고결석 출석인정 절차에 따라 담당 교·강사의 승인을 받아 출석을 인정받을 수 있으며, 사유발생 전 또는 사유종료일로부터 14일 이내에 신청해야 합니다.",
        "basis_paragraphs": ["제1항", "제2항"],
        "conditions": [
            "유고결석 사유별 인정기간 및 증빙서류를 갖추어 담당 교·강사 승인 필요",
            "사유발생 전이나 사유종료일로부터 14일 이내 신청 필수"
        ],
        "exceptions": [
            "최종학기 취·창업의 경우 사유발생일로부터 30일 이내 신청",
            "신청 기한 경과 시 출석인정 사유의 효력 상실"
        ],
        "keywords": ["유고결석", "출석인정", "공결", "증빙서류", "14일", "취업", "질병"],
        "synonyms": ["공결 신청", "병결 출석인정", "결석 사유서", "취업계 출석", "아파서 결석"],
        "example_questions": [
            "아파서 결석했는데 공결(출석인정)은 언제까지 신청해야 하나요?",
            "최종학기 취업으로 인한 출석인정 신청 기한은 어떻게 되나요?"
        ],
    },
    "DKU-2-1-1-ARTICLE-27": {
        "summary": "해당 학기 평점평균이 1.5 미만이거나, 수강신청 과목 중 2과목 이상 과락이면서 동시에 6학점 이상 과락인 경우, 또는 재학 중 수강신청을 하지 않은 경우 학사경고를 받습니다.",
        "basis_paragraphs": ["제1호", "제2호", "제3호", "제4호"],
        "conditions": [
            "해당 학기 성적 평점평균 1.5 미만",
            "해당 학기 2과목 이상 과락 + 동시에 6학점 이상 과락",
            "재학 중 수강신청 미실시",
            "학사경고자는 교수학습개발센터 학습능력진단평가를 받아야 하며, 일정 수준 이하 시 학습역량강화프로그램 필수 이수"
        ],
        "exceptions": [
            "의과대학·치과대학·약학대학은 별도의 유급 규정에 따름",
            "학습능력진단평가·프로그램 미이행 시 다음 학기 수강신청이 제한될 수 있음"
        ],
        "keywords": ["학사경고", "평점평균 1.5", "과락", "6학점", "학습능력진단평가"],
        "synonyms": ["학고", "학고 기준", "성적 경고", "평점 미달"],
        "example_questions": [
            "학사경고는 어떤 경우에 받나요?",
            "학고를 받으면 어떤 불이익이나 조치가 있나요?"
        ],
    },
    "DKU-2-1-1-ARTICLE-26": {
        "summary": "재학 중 연속 3회 학사경고를 받거나, 미등록·미복학, 타 대학 입학, 징계 퇴학, 학사경고 제적 후 재입학하여 2회 학사경고를 받은 경우 제적됩니다.",
        "basis_paragraphs": ["제1호~제8호"],
        "conditions": [
            "재학 중 연속 3회 학사경고를 받은 경우 제적",
            "학사경고 제적자가 재입학한 후 2회 학사경고를 받은 경우 제적",
            "휴학기간 경과 후 다음 학기 등록기간 내 이유 없이 미복학 또는 정해진 기간 내 미등록 시 제적",
            "다른 대학교 입학, 징계에 의한 퇴학 처분 시 제적"
        ],
        "exceptions": [
            "연속 3회 학사경고(누적이 아닌 연속 기준) 및 재입학 후 2회 학사경고 구분 주의"
        ],
        "keywords": ["제적", "학사경고", "연속 3회", "미등록", "미복학", "퇴학"],
        "synonyms": ["학교에서 잘리기", "학고 제적", "제적 사유", "학사경고 몇 번"],
        "example_questions": [
            "학사경고를 몇 번 받으면 제적되나요?",
            "어떤 경우에 학교에서 제적되나요?"
        ],
    },
    "DKU-2-1-2-ARTICLE-7": {
        "summary": "취득 성적이 C+ 이하인 교과목은 재수강할 수 있습니다. 재수강 횟수 제한은 없으나 한 학기 최대 6학점까지만 신청 가능하며, 재수강 성적은 최대 A 이하로 평가되고 기존 성적은 삭제됩니다.",
        "basis_paragraphs": ["제1항", "제2항", "제3항", "제6항"],
        "conditions": [
            "취득 성적이 C+ 이하인 과목에 한해 동일과목 재수강 가능",
            "재수강 횟수 제한 없음, 단 한 학기 재수강 최대 신청학점은 6학점 이내",
            "성적표에 A(Again) 표기, 최고 평가는 A 이하, 기존 성적은 삭제"
        ],
        "exceptions": [
            "학사학위취득유예자는 재수강 불허",
            "재수강 과목은 타 대학과의 교류 수강 불가"
        ],
        "keywords": ["동일과목 재수강", "재수강", "C+ 이하", "6학점", "A 이하", "성적 삭제"],
        "synonyms": ["과목 다시 듣기", "C+ 재수강", "재수강 학점 제한", "재수강 최고 성적", "씨플 재수강"],
        "example_questions": [
            "C+ 과목도 재수강할 수 있나요?",
            "한 학기에 재수강은 최대 몇 학점까지 가능한가요?",
            "재수강하면 최대 몇 등급까지 받을 수 있나요?"
        ],
    },
    "DKU-2-1-2-ARTICLE-7-2": {
        "summary": "이전에 등록한 학기를 삭제하고 재등록하는 학기재수강은 재학 중 2회까지 가능하며, 매회 직전 정규 학기를 포함한 연속 2개 학기까지 승인할 수 있습니다.",
        "basis_paragraphs": ["제1항", "제2항"],
        "conditions": [
            "재학 중 2회에 한하여 학기재수강 가능",
            "매회 직전 정규 학기를 포함한 연속 2개 학기까지 승인 가능"
        ],
        "exceptions": [
            "의과대학, 치과대학, 약학대학은 학기재수강을 승인하지 않음"
        ],
        "keywords": ["학기재수강", "학기 삭제", "재등록", "2회"],
        "synonyms": ["한 학기 통째로 재수강", "학기 리셋", "학기 다시 듣기"],
        "example_questions": [
            "학기재수강은 몇 번까지 할 수 있나요?",
            "의대·치대·약대도 학기재수강이 가능한가요?"
        ],
    },
    "DKU-2-1-2-ARTICLE-7-3": {
        "summary": "4개 학기 이상 이수한 재학생은 정해진 기간에 졸업 시까지 6학점 이내에서 취득 학점을 포기할 수 있으며, 포기한 과목은 성적증명서에 W로 표기되고 평점평균에 반영되지 않습니다.",
        "basis_paragraphs": ["제1항", "제2항", "제3항", "제4항"],
        "conditions": [
            "졸업 시까지 총 6학점 이내에서 학점포기 가능",
            "4개 학기 이상 이수한 재학생에 한해 정해진 기간에 신청 가능",
            "포기 교과목은 성적증명서에 W(Withdraw) 표기 및 평점평균 미반영"
        ],
        "exceptions": [
            "의과대학, 치과대학, 약학대학 학생 및 학사학위취득유예학생은 학점포기 불가"
        ],
        "keywords": ["학점포기", "6학점", "4개 학기", "W 표기", "평점평균 미반영"],
        "synonyms": ["성적 지우기", "과목 삭제", "성적 삭제", "F 학점 지우기", "학점 삭제"],
        "example_questions": [
            "성적이 좋지 않은 과목을 삭제(학점포기)할 수 있나요?",
            "학점포기는 몇 학점까지, 언제부터 신청할 수 있나요?"
        ],
    },
    "DKU-2-1-2-ARTICLE-53-2": {
        "summary": "학사학위취득 유예는 1회 신청 시 1개 학기이며, 연장을 원하면 소정 기간에 재신청하여 총 4개 학기 이내까지 유예할 수 있습니다.",
        "basis_paragraphs": ["제1항", "제2항", "제3항"],
        "conditions": [
            "1회 신청 시 1개 학기 유예, 재신청을 통해 총 4개 학기 이내까지 가능",
            "필요 시 추가 학점 이수 가능하며, 학칙 시행세칙 제10조제2항 기준에 따라 등록금 부과"
        ],
        "exceptions": [
            "유예 기간 종료 후 재신청이 없으면 졸업사정에 포함되어 처리됨",
            "학사학위취득유예자는 동일과목 재수강 및 학점포기 불가 (제7조, 제7조의3)"
        ],
        "keywords": ["학사학위취득의 유예", "졸업유예", "4개 학기", "등록금", "추가 학점"],
        "synonyms": ["졸업 미루기", "졸업 연기", "수료 유예", "졸업유예 신청"],
        "example_questions": [
            "졸업을 미루려면(학사학위취득유예) 어떻게 해야 하나요?",
            "졸업유예는 최대 몇 학기까지 가능한가요?"
        ],
    },
    "DKU-2-1-2-ARTICLE-4": {
        "summary": "학부 학기당 수강학점은 원칙적으로 19학점 이내(최저 12학점, 최종학기 6학점)이며, 직전학기 평점평균 4.0 이상이거나 학점 이월 학생은 각 3학점 이내 추가 수강할 수 있습니다.",
        "basis_paragraphs": ["제1항", "제2항", "제3항"],
        "conditions": [
            "기본 학기당 수강학점: 최대 19학점 이내, 최저 12학점 이상(최종학기 6학점 이상)",
            "직전학기 평점평균 4.0 이상 또는 학점 이월 학생: 각 3학점 이내 추가 수강 가능",
            "혁신융합대학·부트캠프·앵커사업 등 관련 교과목 수강 시 3학점 이내 추가 가능"
        ],
        "exceptions": [
            "과락이 있는 학생 및 의과·치과·약학대학 학생은 성적우수/이월 추가 수강 제외",
            "법학과·해병대군사학과 3~4학년, SW/컴공/통계데이터사이언스/사이버보안 2~3학년, 간호학과·의예과·치의예과·약학과 1~2학년은 21학점 이내",
            "약학과 2022학번 이후 3~6학년은 26학점 이내; 의학과·치의학과 등은 교육과정 편성 학점 이내",
            "사업 관련 추가 3학점은 직전학기 평점평균 4.0 이상 추가 대상자 제외"
        ],
        "keywords": ["학기당 수강학점", "19학점", "최대 학점", "최저 학점", "학점 이월", "4.0 이상", "21학점"],
        "synonyms": ["한 학기 최대 몇 학점", "수강신청 몇 학점", "학점 초과", "최소 수강학점"],
        "example_questions": [
            "한 학기에 최대 몇 학점까지 수강할 수 있나요?",
            "직전 학기 평점이 4.0 이상이면 몇 학점까지 더 들을 수 있나요?",
            "최소 몇 학점 이상 신청해야 하나요?"
        ],
    },
    "DKU-2-1-1-ARTICLE-31": {
        "summary": "학생은 매 학기 정해진 기간에 수강신청을 해야 하며 등록금을 미납하면 수업을 받을 수 없습니다. 학기당 기본 수강신청학점은 19학점 이내이며 단과대학·사업별 예외는 시행세칙으로 정합니다.",
        "basis_paragraphs": ["제1항~제5항"],
        "conditions": [
            "정해진 기간 내 수강신청 및 등록금 납부 필수",
            "학기당 수강신청학점 기본 19학점 이내"
        ],
        "exceptions": [
            "법과·AI융합·해병대군사·간호·의과·치과·약학대학 및 혁신융합·부트캠프·앵커사업 관련 세부 기준은 별도(시행세칙 제4조) 규정"
        ],
        "keywords": ["수강신청", "19학점", "등록금", "교과목 변경"],
        "synonyms": ["수강신청 학점", "수강신청 규정"],
        "example_questions": [
            "학칙상 학기당 기본 수강신청 학점 기준은 어떻게 되나요?"
        ],
    },
    "DKU-2-1-2-ARTICLE-15": {
        "summary": "학부 일반휴학 및 질병휴학은 1회 2개 학기 이내이며, 재학 중 일반휴학은 총 3년·4회를 초과할 수 없습니다. 입대·육아·창업휴학은 일반휴학 기간 및 횟수에 포함되지 않습니다.",
        "basis_paragraphs": ["제1항", "제2항", "제3항", "제4항"],
        "conditions": [
            "일반휴학·질병휴학: 1회 최대 2개 학기, 재학 중 일반휴학 총 3년·4회 이내",
            "육아휴학: 자녀 1명당 1회 2개 학기, 최대 2년(4개 학기)",
            "창업휴학: 최대 2년(4개 학기 연속)",
            "입대휴학: 병역의무 복무 기간"
        ],
        "exceptions": [
            "입대휴학을 위한 1년 미만 일반휴학, 육아휴학, 창업휴학은 총 일반휴학 기간 및 횟수에 미산입",
            "해병대군사학과는 휴학 불허(질병휴학 별도 — 학칙 제21조)"
        ],
        "keywords": ["휴학기간", "휴학횟수", "일반휴학", "총 3년", "4회", "입대휴학", "육아휴학", "창업휴학"],
        "synonyms": ["학부 휴학 몇 학기", "휴학 최대 기간", "군휴학", "휴학 연장"],
        "example_questions": [
            "학부생은 휴학을 최대 몇 년, 몇 번까지 할 수 있나요?",
            "창업휴학이나 육아휴학도 일반휴학 횟수에 포함되나요?"
        ],
    },
    "DKU-2-1-1-ARTICLE-21": {
        "summary": "가사·질병·창업·입대·임신·출산·육아 등의 사유로 휴학할 때에는 휴학원서와 증빙자료를 제출하여 총장의 승인을 받아야 합니다.",
        "basis_paragraphs": ["제1항", "제2항"],
        "conditions": [
            "휴학원서 및 증빙자료 제출 후 총장 승인 필요"
        ],
        "exceptions": [
            "해병대군사학과는 휴학을 허가하지 않음(질병휴학 별도)"
        ],
        "keywords": ["휴학", "휴학원서", "증빙자료", "총장 승인", "해병대군사학과"],
        "synonyms": ["휴학 신청", "휴학 사유"],
        "example_questions": [
            "휴학할 수 있는 사유와 절차는 어떻게 되나요?"
        ],
    },
    "DKU-2-1-1-ARTICLE-19": {
        "summary": "전부(과)는 우리 대학교 학생이 타 학부(전공)·학과로 소속을 옮기는 제도로 캠퍼스 내 전부(과)와 캠퍼스 간 전부(과)로 구분되며, 세부 기준은 시행세칙으로 정합니다.",
        "basis_paragraphs": ["제1항", "제2항"],
        "conditions": [
            "캠퍼스 내 전부(과) 및 캠퍼스 간 전부(과)로 구분",
            "세부 지원자격 및 절차는 학칙 시행세칙 제6장(제21조~제25조)에 따름"
        ],
        "exceptions": [
            "학사구조조정으로 인한 캠퍼스 내 소속 변경은 총장이 별도로 정함"
        ],
        "keywords": ["전부(과)", "전과", "캠퍼스 간 전부(과)", "소속 변경"],
        "synonyms": ["학과 옮기기", "전과 조건", "과 바꾸기", "전공 변경"],
        "example_questions": [
            "학과를 옮기려면(전부/전과) 어떤 규정을 봐야 하나요?"
        ],
    },
    "DKU-2-1-2-ARTICLE-12": {
        "summary": "학부 성적은 시험성적(중간·기말·과제) 80%와 출석 20%로 평가함을 원칙으로 하며, A+(4.5)부터 F(0.0, 59점 이하)까지 등급과 상대평가 누적 분포 기준을 적용합니다.",
        "basis_paragraphs": ["제1항", "제2항"],
        "conditions": [
            "평점평균 산출: ∑(과목별 성적 × 과목별 학점수) / 수강신청 총학점수",
            "시험성적 80% + 출석 20% 원칙",
            "등급: A+(4.5), A(4.0), B+(3.5), B(3.0), C+(2.5), C(2.0), D+(1.5), D(1.0), F(0.0)"
        ],
        "exceptions": [
            "실험·실습·실기 과목의 성적 평가 비율은 별도로 정할 수 있음",
            "교직·평생교육사·문화예술교육사 교과목 등은 별도 평가 기준 적용 가능"
        ],
        "keywords": ["성적평가", "평점평균", "상대평가", "출석 20%", "등급", "A+", "F"],
        "synonyms": ["학점 계산", "성적 비율", "상대평가 비율", "평점 만점"],
        "example_questions": [
            "성적 평가에서 출석과 시험 비율은 어떻게 되나요?",
            "상대평가 A학점 비율 기준은 어떻게 되나요?"
        ],
    },
    "DKU-2-1-1-ARTICLE-47": {
        "summary": "학부 졸업요건은 원칙적으로 졸업요구학점 130학점 이상 취득과 졸업논문 합격이며, 단과대학·학부(과)에 따라 별도 졸업학점 기준이 적용됩니다.",
        "basis_paragraphs": ["제1항"],
        "conditions": [
            "원칙: 졸업요구학점 130학점 이상 취득 + 졸업논문 합격"
        ],
        "exceptions": [
            "일부 단과대학 및 학부(과)는 각 호에 정해진 별도 졸업학점 기준 적용"
        ],
        "keywords": ["졸업요건", "졸업학점", "130학점", "졸업논문"],
        "synonyms": ["졸업 조건", "졸업 몇 학점", "학부 졸업 기준"],
        "example_questions": [
            "학부 졸업을 위해 기본 몇 학점을 이수해야 하나요?"
        ],
    },
    "DKU-2-1-2-ARTICLE-40": {
        "summary": "조기졸업을 신청하려면 6학기 이상 등록, 성적우수(평점평균 4.0 이상) 학기 5회 이상, 전 학년 누적 평점평균 4.2 이상으로 6학기 또는 7학기에 졸업이 가능해야 합니다.",
        "basis_paragraphs": ["제1항", "제2항"],
        "conditions": [
            "6학기 이상 등록",
            "학기 평점평균 4.0 이상 성적우수 학기 5회 이상",
            "전 학년 누적 평점평균 4.2 이상으로 6학기 또는 7학기 졸업 가능"
        ],
        "exceptions": [
            "의과대학, 치과대학, 약학대학, 건축학전공 등 제2항 각 호 대상은 조기졸업 신청 제한"
        ],
        "keywords": ["조기졸업", "6학기", "7학기", "평점평균 4.2", "성적우수 5회"],
        "synonyms": ["빨리 졸업", "조기졸업 조건", "조기졸업 학점"],
        "example_questions": [
            "조기졸업 신청 자격과 평점 기준은 어떻게 되나요?"
        ],
    },
    "DKU-2-1-3-ARTICLE-17": {
        "summary": "대학원생 휴학은 1학기를 1회로 하며, 석사학위과정은 최대 2회(2학기), 박사학위과정 및 통합과정은 최대 3회(3학기)까지 가능합니다. 질병·군복무·해외근무·임신·출산·육아 등 특별 사유 시 초과 승인될 수 있습니다.",
        "basis_paragraphs": ["제1항", "제2항", "제3항", "제4항"],
        "conditions": [
            "1개 학기 수업일수의 3분의 1 이상 수강 불가 시 주임교수·대학원장 승인으로 휴학 가능",
            "1학기 = 1회 기준: 석사과정 최대 2회, 박사·통합과정 최대 3회"
        ],
        "exceptions": [
            "질병, 군복무, 해외근무, 임신·출산·육아 등 특별한 사유 인정 시 대학원장이 횟수 초과 승인 가능"
        ],
        "keywords": ["대학원 휴학", "휴학횟수", "석사 2회", "박사 3회", "통합과정 3회"],
        "synonyms": ["대학원생 휴학 몇 학기", "석사 휴학 기간", "박사 휴학 기간"],
        "example_questions": [
            "대학원생은 몇 학기까지 휴학할 수 있나요?",
            "석사과정과 박사과정의 휴학 횟수 제한이 다른가요?"
        ],
    },
    "DKU-2-1-3-ARTICLE-19": {
        "summary": "대학원생이 등록기간 내에 등록하지 않거나, 휴학기간을 초과하여 복학하지 않는 경우 제적됩니다.",
        "basis_paragraphs": ["제1항", "제2항"],
        "conditions": [
            "등록기간 내 미등록 시 제적",
            "휴학기간 초과 미복학 시 제적"
        ],
        "exceptions": [],
        "keywords": ["대학원 제적", "미등록", "미복학"],
        "synonyms": ["대학원생 제적 사유"],
        "example_questions": [
            "대학원생은 어떤 경우에 제적되나요?"
        ],
    },
    "DKU-2-1-3-ARTICLE-29": {
        "summary": "대학원 학기당 취득학점은 일반대학원 9학점, 특수대학원 6학점이 원칙이며(보충과목 이수자는 15학점까지), 연구지도학점을 추가로 취득할 수 있습니다. 수업시간의 3분의 2 이상 출석하지 않으면 학점을 인정하지 않습니다.",
        "basis_paragraphs": ["제1항", "제3항", "제4항"],
        "conditions": [
            "원칙: 일반대학원 학기당 9학점, 특수대학원 학기당 6학점",
            "보충과목 이수 대상자는 매 학기 15학점(전공 포함)까지 가능",
            "연구지도학점 추가 취득 가능(일반대학원 3학점, 특수대학원 2~3학점)",
            "매 학기 수업시간의 3분의 2 이상 출석해야 학점 인정"
        ],
        "exceptions": [
            "특별한 경우에 한해 담당 교수가 인정하는 방법으로 출석 대체 가능",
            "학과별 추가 취득 예외는 대학원 학칙 시행세칙 제7조 참조"
        ],
        "keywords": ["대학원 학기당 취득학점", "9학점", "6학점", "연구지도학점", "3분의 2 출석"],
        "synonyms": ["대학원 한 학기 몇 학점", "대학원 출석 기준", "대학원 결석 기준"],
        "example_questions": [
            "대학원생은 한 학기에 최대 몇 학점까지 들을 수 있나요?",
            "대학원 출석 인정 기준은 어떻게 되나요?"
        ],
    },
    "DKU-2-1-4-ARTICLE-6": {
        "summary": "일반대학원 수료·학위 취득을 위한 이수학점은 석사과정 33학점(연구지도 9학점 포함), 박사과정 45학점(연구지도 9학점 포함), 석·박사 통합과정 78학점(연구지도 18학점 포함) 이상입니다.",
        "basis_paragraphs": ["제1항", "제2항", "제3항"],
        "conditions": [
            "석사학위과정: 33학점 이상 (연구지도학점 9학점 포함)",
            "석사학위논문대체(연구논문): 39학점 이상 (연구지도학점 9학점 포함)",
            "석사학위논문대체(학위작품): 33학점 이상 (작품지도학점 9학점 포함)",
            "박사학위과정: 45학점 이상 (연구지도학점 9학점 포함)",
            "통합과정: 78학점 이상 (연구지도학점 18학점 포함)"
        ],
        "exceptions": [
            "연계과정·연구과정·특별과정 이수 진학자는 연구지도학점 최대 6학점 감면 가능",
            "채용조건형 계약학과(스마트융합학과)는 연구지도학점 3학점 감면 가능",
            "외국인 신·편입생 중 TOPIK 4급 미만은 대학원한국어 3학점 이수 규정 적용"
        ],
        "keywords": ["석사과정 취득학점", "33학점", "박사 45학점", "통합과정 78학점", "연구지도학점", "논문대체 39학점"],
        "synonyms": ["석사 몇 학점", "박사 몇 학점", "대학원 졸업학점", "석사 이수학점"],
        "example_questions": [
            "석사과정은 몇 학점을 이수해야 하나요?",
            "박사과정과 석박사 통합과정의 필수 취득학점은 얼마인가요?",
            "석사 논문을 연구논문으로 대체하면 몇 학점을 들어야 하나요?"
        ],
    },
    "DKU-2-1-4-ARTICLE-7": {
        "summary": "대학원 학칙 제29조 외 학기당 추가 취득학점 예외로 언어병리학과 석사(+6학점), 스마트융합학과 석사(+3학점), 대학원한국어 이수 외국인(+3학점), 연계과정 12학점 취득자 첫 학기(+3학점) 등을 규정합니다.",
        "basis_paragraphs": ["제1호~제4호"],
        "conditions": [
            "언어병리학과 석사: 9학점 외 6학점 추가 가능",
            "스마트융합학과 석사: 9학점 외 3학점 추가 가능",
            "연계과정 12학점 취득 등록자: 입학 첫 학기 3학점 추가 가능"
        ],
        "exceptions": [
            "특수대학원은 매 학기 6학점 초과 불가(단, 교육대학원 교직보충과목 등 제4호 각 목 예외)"
        ],
        "keywords": ["대학원 학기당 취득학점", "추가 학점", "특수대학원", "언어병리학과", "연계과정"],
        "synonyms": ["대학원 추가 학점", "특수대학원 최대 학점"],
        "example_questions": [
            "특수대학원은 한 학기에 몇 학점까지 수강할 수 있나요?"
        ],
    },
}

# Domain synonym table applied selectively when article title/chapter matches the concept
# (never conflates distinct systems like 학점포기 vs 재수강 or 휴학 vs 졸업유예)
TITLE_SYNONYM_RULES: list[tuple[list[str], list[str]]] = [
    (["복학"], ["복학 신청", "휴학 후 복귀"]),
    (["자퇴"], ["학교 그만두기", "자퇴 절차"]),
    (["재입학"], ["다시 입학", "제적 후 재입학"]),
    (["편입학"], ["편입", "편입생 학점인정"]),
    (["다전공", "복수전공", "부전공"], ["복전", "부전", "이중전공"]),
    (["전부(과)", "전과", "전공변경"], ["학과 옮기기", "과 바꾸기"]),
    (["등록금"], ["학비", "등록금 반환", "등록금 납부"]),
    (["장학"], ["장학금", "성적장학금"]),
    (["계절학기"], ["여름학기", "겨울학기", "방학 수업"]),
    (["졸업논문", "학위청구논문"], ["논문 제출", "논문 심사"]),
    (["자격시험", "외국어시험", "종합시험"], ["대학원 시험", "영어시험 면제", "종시"]),
    (["지도교수"], ["논문 지도교수", "지도교수 변경"]),
    (["연구등록", "수료"], ["수료생 등록", "연구생"]),
    (["유급"], ["의대 유급", "치대 유급", "약대 유급"]),
    (["징계", "상벌"], ["학생 징계", "포상"]),
    (["졸업인증"], ["졸업인증제", "영어 졸업인증"]),
]

STOPWORDS = {
    "한다", "있다", "없는", "경우", "관한", "사항", "다음", "따라", "의하여", "대한",
    "대학교", "단국대학교", "우리", "별도로", "정한다", "다만", "한다.", "이내", "이상",
}


def extract_auto_keywords(article: dict[str, Any]) -> list[str]:
    text = f"{article.get('chapter', '')} {article.get('article_title', '')}"
    tokens = re.findall(r"[가-힣A-Za-z0-9+]+", text)
    kws: list[str] = []
    for tok in tokens:
        if len(tok) < 2 or tok in STOPWORDS or re.match(r"^제\d+[장절조]", tok):
            continue
        if tok not in kws:
            kws.append(tok)
    return kws[:10]


def infer_title_synonyms(article: dict[str, Any]) -> list[str]:
    title_ch = f"{article.get('chapter', '')} {article.get('article_title', '')}"
    syns: list[str] = []
    for triggers, vals in TITLE_SYNONYM_RULES:
        if any(t in title_ch for t in triggers):
            for v in vals:
                if v not in syns:
                    syns.append(v)
    return syns


def build_article_chunks(article: dict[str, Any]) -> list[dict[str, Any]]:
    """
    Article-aware Chunking:
    - 1 primary chunk per active article (combines title, chapter, verified summary, synonyms, and body capped to ~950 chars)
    - Additional paragraph-level sub-chunks if display_text >= 500 chars and >= 2 paragraphs
      so long articles are never truncated by multilingual-e5-small's 512-token limit.
    """
    chunks: list[dict[str, Any]] = []
    header = f"{article['regulation_name']} {article['chapter']} {article['article_number']}({article['article_title']})"
    syn_part = " ".join(article.get("synonyms", []) + article.get("keywords", []))
    sum_part = article.get("summary", "")
    body = article["display_text"]

    # Primary chunk (passage text for E5)
    primary_parts = [header]
    if sum_part:
        primary_parts.append(f"요약: {sum_part}")
    if syn_part:
        primary_parts.append(f"관련어: {syn_part}")
    primary_parts.append(body[:850])
    primary_text = "\n".join(primary_parts)

    chunks.append(
        {
            "chunk_id": f"{article['id']}#main",
            "article_id": article["id"],
            "regulation_id": article["regulation_id"],
            "audience": article["audience"],
            "chunk_type": "article",
            "paragraph_number": None,
            "text": primary_text,
        }
    )

    # Paragraph sub-chunks for long articles
    paragraphs = article.get("paragraphs", [])
    if len(body) >= 500 and len(paragraphs) >= 2:
        for p in paragraphs:
            p_text = p.get("text", "").strip()
            if len(p_text) < 25:
                continue
            p_num = p["number"]
            sub_text = f"{header} 제{p_num}항\n{p_text[:850]}"
            chunks.append(
                {
                    "chunk_id": f"{article['id']}#p{p_num}",
                    "article_id": article["id"],
                    "regulation_id": article["regulation_id"],
                    "audience": article["audience"],
                    "chunk_type": "paragraph",
                    "paragraph_number": p_num,
                    "text": sub_text,
                }
            )

    return chunks


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    PUBLIC_KB_DIR.mkdir(parents=True, exist_ok=True)

    regs = json.loads((PROCESSED_DIR / "parsed_regulations.json").read_text(encoding="utf-8"))
    articles = json.loads((PROCESSED_DIR / "normalized_articles.json").read_text(encoding="utf-8"))
    tables = json.loads((PROCESSED_DIR / "parsed_tables.json").read_text(encoding="utf-8"))
    refs = json.loads((PROCESSED_DIR / "references.json").read_text(encoding="utf-8"))

    by_article_refs = refs.get("by_article", {})
    ext_by_article = refs.get("external_by_article", {})

    final_articles: list[dict[str, Any]] = []
    summaries_list: list[dict[str, Any]] = []
    all_chunks: list[dict[str, Any]] = []

    for a in articles:
        aid = a["id"]
        curated = VERIFIED_KNOWLEDGE.get(aid)
        auto_kws = extract_auto_keywords(a)
        auto_syns = infer_title_synonyms(a)

        if curated and a["status"] == "active":
            summary = curated["summary"]
            conditions = curated["conditions"]
            exceptions = curated["exceptions"]
            keywords = list(dict.fromkeys(curated["keywords"] + auto_kws))
            synonyms = list(dict.fromkeys(curated["synonyms"] + auto_syns))
            example_questions = curated["example_questions"]
            review_status = "verified"
            summaries_list.append(
                {
                    "article_id": aid,
                    "regulation_id": a["regulation_id"],
                    "article_number": a["article_number"],
                    "article_title": a["article_title"],
                    "summary": summary,
                    "basis_paragraphs": curated["basis_paragraphs"],
                    "conditions": conditions,
                    "exceptions": exceptions,
                    "review_status": "verified",
                }
            )
        else:
            summary = ""
            conditions = a.get("conditions", [])
            exceptions = a.get("exceptions", [])
            keywords = auto_kws
            synonyms = auto_syns
            example_questions = []
            review_status = "pending"

        rec = {
            "id": aid,
            "regulation_id": a["regulation_id"],
            "regulation_name": a["regulation_name"],
            "audience": a["audience"],
            "chapter": a["chapter"],
            "section": a.get("section", ""),
            "article_number": a["article_number"],
            "article_title": a["article_title"],
            "original_text": a["original_text"],
            "display_text": a["display_text"],
            "paragraphs": a["paragraphs"],
            "tables": a["tables"],
            "summary": summary,
            "conditions": conditions,
            "exceptions": exceptions,
            "keywords": keywords,
            "synonyms": synonyms,
            "example_questions": example_questions,
            "related_articles": by_article_refs.get(aid, []),
            "external_references": ext_by_article.get(aid, []),
            "revision_date": a["revision_date"],
            "effective_date": a["effective_date"],
            "revision_history": a.get("revision_history", []),
            "source_file": a["source_file"],
            "source_url": a["source_url"],
            "source_locator": a["source_locator"],
            "status": a["status"],
            "review_status": review_status,
        }
        final_articles.append(rec)

        if rec["status"] == "active":
            all_chunks.extend(build_article_chunks(rec))

    # Write static JSON outputs to public/knowledge/
    (PUBLIC_KB_DIR / "regulations.json").write_text(
        json.dumps(regs, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (PUBLIC_KB_DIR / "articles.json").write_text(
        json.dumps(final_articles, ensure_ascii=False), encoding="utf-8"
    )
    (PUBLIC_KB_DIR / "tables.json").write_text(
        json.dumps(tables, ensure_ascii=False), encoding="utf-8"
    )
    (PUBLIC_KB_DIR / "references.json").write_text(
        json.dumps(refs, ensure_ascii=False), encoding="utf-8"
    )
    (PUBLIC_KB_DIR / "summaries.json").write_text(
        json.dumps(summaries_list, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (PUBLIC_KB_DIR / "chunks.json").write_text(
        json.dumps(all_chunks, ensure_ascii=False), encoding="utf-8"
    )

    verified_cnt = sum(1 for x in final_articles if x["review_status"] == "verified")
    active_cnt = sum(1 for x in final_articles if x["status"] == "active")
    sub_cnt = sum(1 for c in all_chunks if c["chunk_type"] == "paragraph")
    print(
        f"Built knowledge base in {PUBLIC_KB_DIR}:\n"
        f"  - regulations: {len(regs)}\n"
        f"  - articles: {len(final_articles)} (active={active_cnt}, deleted={len(final_articles) - active_cnt}, verified_summaries={verified_cnt})\n"
        f"  - chunks: {len(all_chunks)} (primary={len(all_chunks) - sub_cnt}, paragraph_sub={sub_cnt})\n"
        f"  - tables: {len(tables)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
