"""
Phase 2: Build official-grounded Dankook University campus life knowledge base.

Outputs:
- public/knowledge/life_items.json (student_benefit, campus_service, academic_guide,
  graduation, scholarship, career, extracurricular, academic_event)
- public/knowledge/addenda_recent.json (real 2024~2026 addenda from parsed_addenda.json)

All items strictly record official source_url, collected_at, last_verified_at, expires_at,
and review_status. Unverified semester-specific deadlines are never fabricated.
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

COLLECTED_AT = "2026-12-03"
VERIFIED_AT = "2026-12-03"

LIFE_ITEMS: list[dict[str, Any]] = [
    # ===================== A. STUDENT BENEFITS (학생 혜택) =====================
    {
        "id": "DKU-LIFE-BENEFIT-MS365",
        "type": "student_benefit",
        "title": "Microsoft 365 (Office 정품) 무료 지원",
        "summary": "단국대학교 학부·대학원 재학생(휴학생·졸업유예생·연구재학 포함)에게 Word, Excel, PowerPoint 등 Microsoft 365 정품 오피스를 재학 기간 동안 무료로 제공합니다.",
        "audience": ["freshman", "enrolled", "returning", "graduating", "graduate"],
        "campus": "both",
        "cost": "무료 (재학 기간)",
        "post_graduation_available": False,
        "department": "디지털정보원 (IT4U)",
        "conditions": [
            "학부 및 대학원 재학생 (휴학생, 졸업유예생, 연구재학생 포함)",
            "단국대학교 포털 또는 cloudlink.dankook.ac.kr에서 학교 계정 인증 필요"
        ],
        "exceptions": [
            "졸업생, 수료생, 자퇴생, 제적생은 이용 불가 (졸업 후 라이선스 만료)",
            "세부 설치 파일 및 정책은 포털 [커뮤니티 → 자료실 → 프로그램] 또는 IT4U 공지 확인 필요"
        ],
        "required_documents": [],
        "application_steps": [
            "단국대학교 포털 로그인 또는 cloudlink.dankook.ac.kr 접속",
            "포털 검색창에 'MS 365' 검색하여 계정 생성 안내 확인",
            "Microsoft 365 포털 로그인 후 PC/노트북에 Office 설치"
        ],
        "source_url": "https://it4u.dankook.ac.kr/info-1",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-LIFE-BENEFIT-MATLAB", "DKU-LIFE-BENEFIT-IT4U-ALUMNI"],
        "keywords": ["Microsoft 365", "MS 365", "오피스", "엑셀", "워드", "파워포인트", "무료 소프트웨어", "IT4U"],
        "synonyms": ["무료 오피스", "MS오피스", "피피티 무료", "엑셀 무료", "학교 소프트웨어"],
    },
    {
        "id": "DKU-LIFE-BENEFIT-MATLAB",
        "type": "student_benefit",
        "title": "MATLAB & Simulink 캠퍼스 라이선스 무료 지원",
        "summary": "단국대학교 학부·대학원 재학생과 교원은 MathWorks MATLAB 및 주요 툴박스를 개인 PC·노트북에 무료로 설치하여 사용할 수 있습니다.",
        "audience": ["freshman", "enrolled", "returning", "graduating", "graduate"],
        "campus": "both",
        "cost": "무료 (캠퍼스 라이선스)",
        "post_graduation_available": False,
        "department": "디지털정보원 (IT4U)",
        "conditions": [
            "단국대학교 재학생(학부·대학원) 및 교원",
            "학교 웹메일 계정(학번@dankook.ac.kr) 인증 필수"
        ],
        "exceptions": [
            "졸업·수료·제적 이후에는 캠퍼스 라이선스 사용 불가"
        ],
        "required_documents": [],
        "application_steps": [
            "단국대학교 포털 → [커뮤니티] → [자료실] → [프로그램] → 'MATLAB 설치 안내' 확인",
            "단국대 전용 MATLAB 포털에서 학교 웹메일(@dankook.ac.kr)로 MathWorks 계정 인증",
            "설치 파일 다운로드 후 라이선스 활성화"
        ],
        "source_url": "https://it4u.dankook.ac.kr/info-1",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-LIFE-BENEFIT-SPSS", "DKU-LIFE-BENEFIT-MS365"],
        "keywords": ["MATLAB", "Simulink", "매트랩", "공학 소프트웨어", "툴박스", "캠퍼스 라이선스"],
        "synonyms": ["매트랩 무료", "매트랩 설치", "시뮬링크"],
    },
    {
        "id": "DKU-LIFE-BENEFIT-SPSS",
        "type": "student_benefit",
        "title": "IBM SPSS 통계 분석 소프트웨어 지원",
        "summary": "단국대학교 재학생은 논문 작성 및 통계 분석용 IBM SPSS(64bit)를 학교 캠퍼스 라이선스로 이용할 수 있습니다.",
        "audience": ["enrolled", "returning", "graduating", "graduate"],
        "campus": "both",
        "cost": "무료 (동시 사용자 제한 라이선스)",
        "post_graduation_available": False,
        "department": "디지털정보원 (IT4U)",
        "conditions": [
            "단국대학교 재학생(학부·대학원)",
            "교내 동시 사용자 수 제한 라이선스 정책 준수"
        ],
        "exceptions": [
            "동시 접속 인원 초과 시 일시적으로 실행이 제한될 수 있음",
            "졸업 후 이용 불가"
        ],
        "required_documents": [],
        "application_steps": [
            "단국대학교 포털 → [커뮤니티] → [자료실] → [프로그램] → 'SPSS 설치 안내' 접속",
            "버전별 설치 파일 및 라이선스 가이드 다운로드 후 설치"
        ],
        "source_url": "https://it4u.dankook.ac.kr/info-1",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-LIFE-BENEFIT-MATLAB", "DKU-LIFE-BENEFIT-MS365"],
        "keywords": ["SPSS", "통계", "통계 프로그램", "논문 분석", "캠퍼스 소프트웨어"],
        "synonyms": ["SPSS 설치", "통계 소프트웨어 무료", "논문 통계 프로그램"],
    },
    {
        "id": "DKU-LIFE-BENEFIT-IT4U-ALUMNI",
        "type": "student_benefit",
        "title": "졸업생 IT4U 맞춤정보 및 웹서비스 안내",
        "summary": "졸업생은 IT4U 졸업생 맞춤정보를 통해 포털·웹정보시스템 연계, 증명서 발급, 이메일 정책 등 졸업 후 이용 가능한 교내 IT 서비스를 확인할 수 있습니다.",
        "audience": ["graduating", "alumni"],
        "campus": "both",
        "cost": "서비스별 상이 (증명서 발급은 유료)",
        "post_graduation_available": True,
        "department": "디지털정보원 (IT4U)",
        "conditions": [
            "단국대학교 졸업생(학번 기반 포털 계정 보유자)"
        ],
        "exceptions": [
            "MS 365·MATLAB·SPSS 등 재학생 전용 소프트웨어 라이선스는 졸업 후 이용 불가",
            "웹메일(Gmail/M365) 용량·유지 정책은 디지털정보원 최신 공지 확인 필요"
        ],
        "required_documents": [],
        "application_steps": [
            "IT4U 졸업생 맞춤정보(dankook.ac.kr/web/it4u/info-4) 접속",
            "이용 가능한 포털/이메일/증명서 서비스 안내 확인"
        ],
        "source_url": "https://www.dankook.ac.kr/web/it4u/info-4",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-LIFE-SERVICE-ICERT"],
        "keywords": ["졸업생", "IT4U", "졸업생 맞춤정보", "학교 이메일", "졸업 후 혜택"],
        "synonyms": ["졸업생 이메일", "졸업 후 소프트웨어", "졸업생 포털"],
    },

    # ===================== B. CAMPUS SERVICES (교내 서비스) =====================
    {
        "id": "DKU-LIFE-SERVICE-ICERT",
        "type": "campus_service",
        "title": "인터넷 증명발급 (icert.dankook.ac.kr)",
        "summary": "재학생·휴학생·졸업생이 재학증명서, 성적증명서, 졸업(예정)증명서 등 각종 제증명을 온라인으로 출력하거나 PDF·전자문서지갑으로 발급받을 수 있는 공식 서비스입니다.",
        "audience": ["freshman", "enrolled", "returning", "graduating", "graduate", "alumni"],
        "campus": "both",
        "cost": "졸업생 기준 프린트 1,000원 / 이메일·팩스 1,500원 / PDF·전자문서지갑 3,000원 (재학생 수수료는 시스템 확인)",
        "post_graduation_available": True,
        "department": "교내 CS경영센터 (죽전 031-8005-2493~5 / 천안 041-550-1372~3)",
        "conditions": [
            "학번 및 비밀번호 로그인 (아이서티 연동)",
            "프린터 출력, 이메일·팩스 전송, PDF/전자문서지갑 전송 지원"
        ],
        "exceptions": [
            "증명서 발급 오류: 아이서티 1544-5973 / 결제 오류: KG이니시스 1588-4954",
            "수수료 및 무료 발급 대상은 학적 상태에 따라 달라질 수 있으므로 발급 화면에서 확인"
        ],
        "required_documents": [],
        "application_steps": [
            "인터넷 증명발급(https://icert.dankook.ac.kr/) 접속",
            "학번 및 비밀번호로 로그인",
            "발급할 증명서(성적/재학/졸업증명서 등) 및 수령 방식 선택 후 결제·발급"
        ],
        "source_url": "https://icert.dankook.ac.kr/",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-LIFE-GUIDE-CERT", "DKU-LIFE-BENEFIT-IT4U-ALUMNI"],
        "keywords": ["증명서", "인터넷 증명발급", "icert", "재학증명서", "성적증명서", "졸업증명서", "PDF"],
        "synonyms": ["증명서 발급", "성적표 출력", "졸업증명서 뽑기", "전자문서지갑"],
    },

    # ===================== C. ACADEMIC GUIDES (학사행정 신청 가이드) =====================
    {
        "id": "DKU-LIFE-GUIDE-LEAVE",
        "type": "academic_guide",
        "title": "휴학 신청 가이드 (일반·질병·입대·육아·창업휴학)",
        "summary": "웹정보시스템에서 온라인으로 휴학을 신청할 수 있습니다. 일반휴학은 종강 후~개강 전 신청 시 등록금 미납 휴학이 가능하며, 개강 이후 신청 시 등록금 납부가 필요합니다.",
        "audience": ["freshman", "enrolled", "returning", "graduate"],
        "campus": "both",
        "cost": "개강 전 일반휴학 무료 (개강 후 휴학은 등록금 납부 필수)",
        "post_graduation_available": False,
        "department": "교무처 학사팀 / 대학원 교학처 교학행정팀",
        "conditions": [
            "학부 일반휴학: 1회 최대 2개 학기, 총 3년·4회 이내 (학칙 시행세칙 제15조)",
            "대학원 휴학: 1학기=1회, 석사 최대 2회·박사/통합 최대 3회 (대학원 학칙 제17조)",
            "재학 중 일반휴학 시 지도교수(또는 주임교수) 온라인 상담·승인 필요"
        ],
        "exceptions": [
            "입대·육아·창업휴학은 학부 일반휴학 총 기간·횟수에 미포함",
            "해병대군사학과는 일반휴학 불허 (질병휴학 별도)",
            "정확한 학기별 휴학 신청 마감일은 매 학기 학사공지 확인 필요"
        ],
        "required_documents": [
            "일반휴학: 온라인 신청 및 지도교수 상담 승인",
            "질병휴학: 4주 이상 치료 필요 종합병원 진단서 (사유발생 1주 이내 제출)",
            "입대휴학: 입영통지서 사본 업로드"
        ],
        "application_steps": [
            "단국대학교 포털 → 웹정보시스템 로그인",
            "[학사정보] → [학적관리] → [학적변동신청(휴학신규)] 선택",
            "휴학 종류 선택 및 증빙서류 첨부(해당 시) 후 신청서 저장",
            "지도교수 상담 승인 및 학사팀 최종 승인 여부 확인"
        ],
        "source_url": "https://cms.dankook.ac.kr/ko/web/kor/register1",
        "effective_date": "2026-08-31",
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-1-ARTICLE-21", "DKU-2-1-2-ARTICLE-15", "DKU-2-1-3-ARTICLE-17"],
        "keywords": ["휴학 신청", "일반휴학", "군휴학", "입대휴학", "질병휴학", "웹정보시스템", "지도교수 상담"],
        "synonyms": ["휴학하는 법", "휴학 절차", "군대 휴학 방법", "미등록 휴학"],
    },
    {
        "id": "DKU-LIFE-GUIDE-RETURN",
        "type": "academic_guide",
        "title": "복학 신청 가이드",
        "summary": "휴학 기간 종료 후 웹정보시스템에서 복학을 신청하고 승인 완료 뒤 수강신청 및 등록금 납부를 진행합니다. 휴학기간 경과 후 미복학 시 제적될 수 있습니다.",
        "audience": ["returning", "graduate"],
        "campus": "both",
        "cost": "해당 학기 등록금 납부",
        "post_graduation_available": False,
        "department": "교무처 학사팀 / 대학원 교학처 교학행정팀",
        "conditions": [
            "매 학기 학교가 공고한 정규 복학 신청 기간 내 신청",
            "복학 승인 후 수강신청 및 등록금 납부 진행"
        ],
        "exceptions": [
            "휴학기간 경과 후 다음 학기 등록기간 내 이유 없이 미복학 시 제적 (학칙 제26조, 대학원 학칙 제19조)",
            "장학금 수혜 대상 복학생은 복학 승인 및 증빙서류 제출 시기에 따라 등록금 고지서 반영 여부가 달라질 수 있음",
            "정확한 학기별 복학 기간은 학교 일반공지 확인 필요"
        ],
        "required_documents": [
            "일반 복학: 별도 서류 없이 온라인 신청",
            "군제대 복학: 전역증 사본 또는 병적증명서 (전역예정자는 전역예정증명서 등 공지 기준)"
        ],
        "application_steps": [
            "단국대학교 포털 → 웹정보시스템 로그인",
            "[학사정보] → [학적관리] → [학적변동신청(복학신규)] 선택 및 저장",
            "군제대 복학 시 증빙서류 업로드",
            "복학 승인 확인 후 수강신청 및 등록금 납부"
        ],
        "source_url": "https://cms.dankook.ac.kr/ko/web/kor/register1",
        "effective_date": "2026-08-31",
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-1-ARTICLE-26", "DKU-2-1-3-ARTICLE-19", "DKU-LIFE-GUIDE-LEAVE"],
        "keywords": ["복학 신청", "군복학", "제대 복학", "전역증", "학적변동신청"],
        "synonyms": ["복학하는 법", "복학 절차", "군대 복학"],
    },
    {
        "id": "DKU-LIFE-GUIDE-TRANSFER",
        "type": "academic_guide",
        "title": "전부(과) / 전과 신청 가이드",
        "summary": "타 학부(전공)·학과로 소속을 변경하는 전부(과)는 캠퍼스 내 전부(과)와 캠퍼스 간 전부(과)로 구분되며, 학년별 수료학점 요건과 교무처 선발 절차를 거쳐 진행됩니다.",
        "audience": ["freshman", "enrolled", "returning"],
        "campus": "both",
        "cost": "전형 관련 세부사항은 매 학년도 모집공고 확인",
        "post_graduation_available": False,
        "department": "캠퍼스별 교무처 학사팀",
        "conditions": [
            "2학년 진급예정자 총 30학점 이상, 3학년 진급예정자 총 60학점 이상 이수 등 학칙 시행세칙 제6장 요건 충족",
            "전입 후 전입 학부(과)의 지정 기초·전공과목 이수 필수 (학칙 제19조의2, 시행세칙 제25조)"
        ],
        "exceptions": [
            "일부 학과(의·치·약·간호·사범·글로벌SW융합전공 등) 및 캠퍼스 간 전부(과)는 별도 제한 및 선발기준 적용",
            "모집 인원 및 정확한 접수 기간은 매 학년도 교무처 전부(과) 시행 공고 확인 필수"
        ],
        "required_documents": [
            "전부(과) 지원서 및 학업계획서 등 해당 학년도 공고 서류"
        ],
        "application_steps": [
            "교무처 홈페이지 일반공지에서 해당 학년도 전부(과) 모집요강·여석 확인",
            "지원자격(이수학점·평점·제한학과 여부) 점검",
            "접수 기간 내 캠퍼스별 교무처(웹정보시스템)로 신청 및 면접·전형 응시"
        ],
        "source_url": "https://www.dankook.ac.kr/",
        "effective_date": "2026-08-31",
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-1-ARTICLE-19", "DKU-2-1-2-ARTICLE-24", "DKU-2-1-2-ARTICLE-25"],
        "keywords": ["전부(과)", "전과", "캠퍼스 간 전과", "학과 변경", "전과 조건"],
        "synonyms": ["과 바꾸기", "학과 옮기기", "전과 신청 방법"],
    },
    {
        "id": "DKU-LIFE-GUIDE-MULTIMAJOR",
        "type": "academic_guide",
        "title": "다전공(복수전공·부전공·연계전공) 신청 가이드",
        "summary": "주전공 외 제2전공·제3전공을 함께 이수하는 다전공 제도입니다. 주전공 졸업요건을 충족해야 다전공 학위가 수여되며, 다전공 포기 시 포기 학기말에 주전공 학위 수여가 가능합니다.",
        "audience": ["freshman", "enrolled", "returning"],
        "campus": "both",
        "cost": "별도 추가 등록금 없음 (정규 학기 범위 내)",
        "post_graduation_available": False,
        "department": "캠퍼스별 교무처 학사팀 및 해당 전공 학과사무실",
        "conditions": [
            "학칙 시행세칙 제7장(다전공) 기준 충족",
            "주전공(제1전공) 졸업요건 충족 필수 (시행세칙 제32조)"
        ],
        "exceptions": [
            "의과·치과·약학·간호·사범계열 등 일부 전공은 다전공 이수 제한 가능",
            "정확한 매 학기 신청 기간 및 학과별 선발 기준은 교무처 공지 확인 필요"
        ],
        "required_documents": [
            "웹정보시스템 다전공 신청서 (학과별 추가 서류는 공고 확인)"
        ],
        "application_steps": [
            "매 학기 다전공 신청 공고에서 지원 가능 전공 및 이수 학점 확인",
            "포털 → 웹정보시스템 → 학사정보에서 다전공 신청",
            "선발 결과 확인 후 졸업자가진단에서 다전공 이수 현황 주기적 점검"
        ],
        "source_url": "https://www.dankook.ac.kr/",
        "effective_date": "2026-08-31",
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-2-ARTICLE-32"],
        "keywords": ["다전공", "복수전공", "부전공", "연계전공", "제2전공"],
        "synonyms": ["복전 신청", "부전 신청", "복수전공 포기"],
    },
    {
        "id": "DKU-LIFE-GUIDE-WAIVER",
        "type": "academic_guide",
        "title": "학점포기 신청 가이드",
        "summary": "4개 학기 이상 이수한 재학생은 정해진 기간에 졸업 시까지 총 6학점 이내에서 취득 학점을 포기할 수 있으며, 포기 과목은 성적증명서에 W로 표기되고 평점평균에서 제외됩니다.",
        "audience": ["enrolled", "returning", "graduating"],
        "campus": "both",
        "cost": "무료",
        "post_graduation_available": False,
        "department": "교무처 학사팀",
        "conditions": [
            "4개 학기 이상 이수한 재학생",
            "졸업 시까지 최대 6학점 이내 (학칙 시행세칙 제7조의3)"
        ],
        "exceptions": [
            "의과대학·치과대학·약학대학 학생 및 학사학위취득유예학생은 학점포기 불가",
            "포기한 학점은 취득학점에서도 차감되므로 졸업요건 학점 부족 여부 사전 확인 필수",
            "구체적 신청 기간은 매 학기 학사공지 확인 필요"
        ],
        "required_documents": [],
        "application_steps": [
            "학점포기 후 졸업학점·전공필수 충족 여부를 졸업자가진단으로 사전 점검",
            "매 학기 공고된 학점포기 신청 기간에 웹정보시스템에서 과목 선택·신청",
            "처리 완료 후 성적표 W(Withdraw) 표기 및 평점 변동 확인"
        ],
        "source_url": "https://www.dankook.ac.kr/",
        "effective_date": "2026-08-31",
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-2-ARTICLE-7-3", "DKU-2-1-2-ARTICLE-7"],
        "keywords": ["학점포기", "W 표기", "6학점", "4개 학기", "성적 삭제"],
        "synonyms": ["학점포기 신청 방법", "성적 지우기 절차", "과목 포기"],
    },
    {
        "id": "DKU-LIFE-GUIDE-DEFER",
        "type": "academic_guide",
        "title": "학사학위취득유예(졸업유예) 신청 가이드",
        "summary": "졸업요건을 충족한 학생이 졸업을 연기하고자 할 때 1회 1개 학기 단위로 최대 4개 학기 이내까지 신청할 수 있습니다. 추가 학점 이수 시 수강학점에 따라 등록금이 부과됩니다.",
        "audience": ["graduating"],
        "campus": "both",
        "cost": "추가 수강학점 구간에 따라 학칙 시행세칙 제10조제2항 기준 등록금 부과 (미수강 시 기준은 공고 확인)",
        "post_graduation_available": False,
        "department": "교무처 학사팀",
        "conditions": [
            "졸업요건 충족 예정자 (학칙 제47조제8항, 학칙 시행세칙 제53조의2)",
            "1회 1개 학기, 연장 시 재신청하여 총 4개 학기 이내"
        ],
        "exceptions": [
            "유예 기간 종료 후 재신청하지 않으면 졸업사정에 자동 포함",
            "학사학위취득유예자는 동일과목 재수강 및 학점포기 불가 (시행세칙 제7조, 제7조의3)",
            "매 학기 정확한 신청 기간은 학사공지 확인 필요"
        ],
        "required_documents": [],
        "application_steps": [
            "졸업자가진단으로 졸업요건 충족 여부 확인",
            "공고된 학사학위취득유예 신청 기간에 웹정보시스템에서 신청",
            "추가 수강 여부 결정 후 등록 기간 내 해당 등록금 납부"
        ],
        "source_url": "https://www.dankook.ac.kr/web/kor/thesis",
        "effective_date": "2026-08-31",
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-2-ARTICLE-53-2", "DKU-2-1-2-ARTICLE-10", "DKU-LIFE-GRAD-COMPARE"],
        "keywords": ["학사학위취득유예", "졸업유예", "4개 학기", "졸업 연기"],
        "synonyms": ["졸업 미루기 신청", "졸업유예 방법", "졸업유예 등록금"],
    },
    {
        "id": "DKU-LIFE-GUIDE-EXCUSED",
        "type": "academic_guide",
        "title": "유고결석(공결) 출석인정 신청 가이드",
        "summary": "질병·경조사·병역·최종학기 취·창업 등 부득이한 사유로 결석한 경우 증빙서류를 갖추어 사유발생 전 또는 사유종료일로부터 14일 이내에 출석인정을 신청해야 합니다.",
        "audience": ["freshman", "enrolled", "returning", "graduating"],
        "campus": "both",
        "cost": "무료",
        "post_graduation_available": False,
        "department": "소속 단과대학 교학행정팀 및 담당 교·강사",
        "conditions": [
            "사유발생 전 또는 사유종료일로부터 14일 이내 신청 (학칙 시행세칙 제12조의2)",
            "담당 교·강사의 출석인정 승인 필요"
        ],
        "exceptions": [
            "최종학기 취·창업의 경우 사유발생일로부터 30일 이내 신청",
            "기한 경과 시 출석인정 사유 효력 상실"
        ],
        "required_documents": [
            "질병/상해: 진단서 또는 진료확인서 등 규정상 증빙서류",
            "예비군/병역: 교육필증 또는 소집통지서",
            "최종학기 취·창업: 재직증명서·4대보험 가입확인서 등 공고 서류"
        ],
        "application_steps": [
            "유고결석 사유별 증빙서류 발급",
            "사유종료일로부터 14일 이내(취·창업은 30일 이내) 웹정보시스템 유고결석 신청",
            "승인된 출석인정서를 담당 교·강사에게 확인 요청"
        ],
        "source_url": "https://rule.dankook.ac.kr/",
        "effective_date": "2026-08-31",
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-2-ARTICLE-12-2", "DKU-2-1-1-ARTICLE-33"],
        "keywords": ["유고결석", "공결", "출석인정", "14일", "취업계", "병결"],
        "synonyms": ["공결 신청 방법", "아파서 결석 서류", "예비군 공결", "취업 출석인정"],
    },
    {
        "id": "DKU-LIFE-GUIDE-CERT",
        "type": "academic_guide",
        "title": "증명서 발급 신청 가이드 (재학·성적·졸업증명서)",
        "summary": "단국대학교 인터넷 증명발급 시스템(icert.dankook.ac.kr)에서 온라인 출력·PDF·전자문서지갑으로 발급하거나, 교내 무인발급기·CS경영센터를 통해 발급받을 수 있습니다.",
        "audience": ["freshman", "enrolled", "returning", "graduating", "graduate", "alumni"],
        "campus": "both",
        "cost": "졸업생 온라인 기준: 출력 1,000원 / 이메일·팩스 1,500원 / PDF·전자문서지갑 3,000원",
        "post_graduation_available": True,
        "department": "교내 CS경영센터 (죽전 031-8005-2493~5 / 천안 041-550-1372~3)",
        "conditions": [
            "본인 학번 로그인 (아이서티 인터넷 증명발급)"
        ],
        "exceptions": [
            "발급 오류 문의: 아이서티 1544-5973 / 결제 오류: KG이니시스 1588-4954"
        ],
        "required_documents": [],
        "application_steps": [
            "https://icert.dankook.ac.kr/ 접속 후 로그인",
            "필요한 국문/영문 증명서 선택 및 수령 방법 지정",
            "결제 완료 후 즉시 출력 또는 PDF/전자문서지갑 수령"
        ],
        "source_url": "https://icert.dankook.ac.kr/",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-LIFE-SERVICE-ICERT"],
        "keywords": ["증명서 발급", "성적증명서", "재학증명서", "졸업증명서", "icert"],
        "synonyms": ["증명서 떼는 법", "영문 성적증명서", "졸업예정증명서"],
    },

    # ===================== D. GRADUATION (졸업 관련 정보) =====================
    {
        "id": "DKU-LIFE-GRAD-SELFCHECK",
        "type": "graduation",
        "title": "공식 졸업이수 자가진단 시뮬레이션 안내",
        "summary": "단국대학교 포털(웹정보시스템)의 졸업이수 자가진단 메뉴에서 본인의 입학연도·학과·다전공 기준에 따른 취득학점과 부족 영역을 공식적으로 점검할 수 있습니다.",
        "audience": ["enrolled", "returning", "graduating"],
        "campus": "both",
        "cost": "무료",
        "post_graduation_available": False,
        "department": "소속 단과대학 교학행정팀 / 학과사무실",
        "conditions": [
            "포털 로그인 후 [웹정보시스템] → [학사정보] → [졸업관리] (또는 성적 메뉴 내 이수/졸업사정 시뮬레이션)",
            "주전공·다전공·교직이수 등 본인 이수 과정 반영 가능"
        ],
        "exceptions": [
            "입학연도별·학과별 교육과정 및 졸업인증제 기준이 상이하므로, 최종 졸업 가능 여부는 반드시 공식 졸업자가진단과 학과사무실 확인 필요"
        ],
        "required_documents": [],
        "application_steps": [
            "단국대학교 포털 → 웹정보시스템 로그인",
            "[학사정보] → [졸업관리] → 졸업이수 자가진단 시뮬레이션 실행(초기화 및 재생성)",
            "부족 학점·교양/전공 영역·졸업논문/인증 요건 확인 후 지도교수 또는 학과사무실 상담"
        ],
        "source_url": "https://www.dankook.ac.kr/web/kor/thesis",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-1-ARTICLE-47", "DKU-2-1-2-ARTICLE-53-2"],
        "keywords": ["졸업자가진단", "졸업 시뮬레이션", "졸업사정", "졸업요건 확인", "수료", "초과학기"],
        "synonyms": ["졸업 가능 여부 확인", "졸업 학점 확인", "자가진단표 출력"],
    },

    # ===================== E. SCHOLARSHIP (장학금 - P1) =====================
    {
        "id": "DKU-LIFE-SCHOLAR-MERIT",
        "type": "scholarship",
        "title": "교내 성적·학업우수 및 성적향상 장학금 안내",
        "summary": "범정·혜당장학금(캠퍼스 최우수), 성적우수(단우 등) 장학금, 직전 학기 2.0 미만에서 3.5 이상 향상 시 지급되는 성적향상장학금 등 다양한 교내 장학 제도가 운영됩니다.",
        "audience": ["freshman", "enrolled", "returning", "graduating"],
        "campus": "both",
        "cost": "등록금 범위 내 감면 또는 장학금 지급",
        "post_graduation_available": False,
        "department": "학생처 장학팀",
        "conditions": [
            "대다수 교내 장학금은 정해진 신청 기간(1학기: 전년도 12월경, 2학기: 6월경) 내 학생 본인이 직접 포털에서 신청해야 선발 대상 포함",
            "일반적으로 직전 학기 최저 취득학점(통상 1~3학년 15학점, 4학년 12학점 이상) 및 평점 기준 충족 필요"
        ],
        "exceptions": [
            "미신청 시 수혜 포기로 간주되므로 성적장학금도 반드시 기간 내 신청 여부 공지 확인",
            "장학금별 세부 지급액·학점·평점 기준은 매 학기 장학생 선발 공고 확인 필수"
        ],
        "required_documents": [
            "포털 온라인 장학 신청서 (유형별 증빙서류는 공고 확인)"
        ],
        "application_steps": [
            "학교 홈페이지 일반공지 및 학과 공지에서 해당 학기 교내 장학생 선발 안내 확인",
            "단국대학교 포털(웹정보시스템) 장학 신청 메뉴에서 기간 내 신청",
            "선발 결과 및 등록금 고지서 감면 반영 여부 확인"
        ],
        "source_url": "https://www.dankook.ac.kr/",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-LIFE-SCHOLAR-WORK-WELFARE", "DKU-LIFE-EXTRA-MILEAGE"],
        "keywords": ["교내 장학금", "성적장학금", "범정장학금", "혜당장학금", "성적향상장학금", "장학 신청"],
        "synonyms": ["성적우수 장학금 조건", "장학금 신청 기간", "장학금 최저 학점"],
    },
    {
        "id": "DKU-LIFE-SCHOLAR-WORK-WELFARE",
        "type": "scholarship",
        "title": "국가장학금 · 근로 · 봉사 · 복지 · DKU 마일리지 장학금",
        "summary": "한국장학재단 국가장학금(1차·2차)을 비롯해 교내 근로장학금, 봉사장학금, 보훈·복지(저소득)장학금, 단국가족장학금, DKU 마일리지 장학금 등이 운영됩니다.",
        "audience": ["freshman", "enrolled", "returning", "graduating"],
        "campus": "both",
        "cost": "장학 유형별 상이",
        "post_graduation_available": False,
        "department": "학생처 장학팀 / 한국장학재단",
        "conditions": [
            "국가장학금: 한국장학재단 신청 기간(1차·2차) 내 신청 및 가구원 동의",
            "교내 근로·봉사·복지·마일리지 장학금: 매 학기 선발 공고 기준 충족 및 기한 내 신청"
        ],
        "exceptions": [
            "복학생은 복학 승인 및 필요 서류 제출 시점에 따라 등록금 고지서 우선감면 여부가 달라질 수 있음",
            "등록금 분납 신청 시 국가장학금 지급 시점이 달라질 수 있으므로 공지 확인 필요"
        ],
        "required_documents": [
            "유형별 소득분위·가족관계·보훈·장애 등 증빙서류 (공고 기준)"
        ],
        "application_steps": [
            "국가장학금은 한국장학재단(kosaf.go.kr), 교내 장학금은 단국대 포털에서 신청",
            "DKU 마일리지 장학금은 영웅스토리 비교과 참여로 마일리지 적립 후 안내에 따라 확인"
        ],
        "source_url": "https://www.dankook.ac.kr/",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-LIFE-SCHOLAR-MERIT", "DKU-LIFE-EXTRA-MILEAGE"],
        "keywords": ["국가장학금", "근로장학금", "봉사장학금", "복지장학금", "DKU 마일리지 장학금", "단국가족장학금"],
        "synonyms": ["교내 근로 신청", "국장 신청", "마일리지 장학금"],
    },

    # ===================== F. CAREER (취업 및 진로 - P1) =====================
    {
        "id": "DKU-LIFE-CAREER-CENTER",
        "type": "career",
        "title": "대학일자리플러스센터 & 취업지원 서비스 (job.dankook.ac.kr)",
        "summary": "취창업지원처(대학일자리플러스센터)에서 재학생·졸업생에게 1:1 진로·취업 컨설팅, 자소서·면접 피드백, 교내 추천채용, 직무역량 강화 프로그램을 무료로 제공합니다.",
        "audience": ["freshman", "enrolled", "returning", "graduating", "graduate", "alumni"],
        "campus": "both",
        "cost": "무료",
        "post_graduation_available": True,
        "department": "취창업지원처 대학일자리플러스센터",
        "conditions": [
            "단국대학교 재학생, 졸업예정자, 졸업생 및 지역 청년 이용 가능",
            "영웅스토리(youngwoong.dankook.ac.kr) 및 취업포털(job.dankook.ac.kr)에서 상담·프로그램 신청"
        ],
        "exceptions": [
            "교내 추천채용 및 일부 특화 프로그램은 학년·졸업여부·추천 요건이 별도 적용될 수 있음"
        ],
        "required_documents": [],
        "application_steps": [
            "취업지원 포털(https://job.dankook.ac.kr/) 또는 영웅스토리 접속",
            "1:1 진로·취업 컨설팅 예약 또는 추천채용·취업 프로그램 신청",
            "이력서/자소서 첨삭 및 모의면접 참여"
        ],
        "source_url": "https://job.dankook.ac.kr/",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-LIFE-EXTRA-YOUNGWOONG"],
        "keywords": ["대학일자리플러스센터", "취업지원", "진로상담", "자소서 첨삭", "추천채용", "모의면접", "job.dankook.ac.kr"],
        "synonyms": ["취업 상담", "자소서 피드백", "졸업생 취업 지원", "학교 추천채용"],
    },

    # ===================== G. EXTRACURRICULAR (비교과 & 마일리지 - P1) =====================
    {
        "id": "DKU-LIFE-EXTRA-YOUNGWOONG",
        "type": "extracurricular",
        "title": "영웅스토리 (Young熊 Story) 비교과 프로그램 안내",
        "summary": "단국대학교 통합 비교과 플랫폼 영웅스토리에서 학습법 워크숍, 자율학습·AX-EL 클럽, 진로·취업·심리 상담 등 학점 외 역량 강화 프로그램을 신청하고 이수 이력을 관리할 수 있습니다.",
        "audience": ["freshman", "enrolled", "returning", "graduating"],
        "campus": "both",
        "cost": "무료 (프로그램별 지원금/장학 연계)",
        "post_graduation_available": False,
        "department": "미래교육혁신원 / 각 비교과 운영부서",
        "conditions": [
            "단국대학교 재학생 포털 계정으로 영웅스토리 로그인",
            "[개인비교과] 또는 [그룹비교과] 메뉴에서 프로그램별 신청"
        ],
        "exceptions": [
            "정규 교과목이 아니므로 졸업학점에는 포함되지 않으나, DKU 마일리지 및 비교과 인증 이력으로 관리됨",
            "프로그램별 모집 일정은 영웅스토리 실시간 공고 확인 필요"
        ],
        "required_documents": [],
        "application_steps": [
            "영웅스토리(https://youngwoong.dankook.ac.kr) 접속 및 로그인",
            "[개인비교과] 또는 [그룹비교과] 메뉴에서 관심 프로그램 검색 및 신청",
            "프로그램 이수 및 만족도 조사 완료 후 마일리지 적립 확인"
        ],
        "source_url": "https://www.dankook.ac.kr/ko/web/kor/extracurricular1",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-LIFE-EXTRA-MILEAGE", "DKU-LIFE-CAREER-CENTER"],
        "keywords": ["영웅스토리", "비교과", "비교과 프로그램", "학습법 워크숍", "AX-EL", "자율학습"],
        "synonyms": ["영웅스토리 신청", "비교과 듣는 법", "비교과 마일리지"],
    },
    {
        "id": "DKU-LIFE-EXTRA-MILEAGE",
        "type": "extracurricular",
        "title": "DKU 마일리지 제도 안내",
        "summary": "영웅스토리를 통한 비교과 프로그램 이수, 역량 진단, 상담, 설문조사 참여 시 DKU 마일리지가 적립되며, 적립 마일리지는 장학금 선발 및 우수 학생 지원 등에 활용됩니다.",
        "audience": ["freshman", "enrolled", "returning", "graduating"],
        "campus": "both",
        "cost": "무료",
        "post_graduation_available": False,
        "department": "미래교육혁신원 / 학생처",
        "conditions": [
            "영웅스토리 연계 비교과 활동 이수 및 만족도 설문 완료 시 적립"
        ],
        "exceptions": [
            "마일리지 장학금 지급 기준 및 학기별 배점은 매 학기 운영 공지 확인 필요"
        ],
        "required_documents": [],
        "application_steps": [
            "영웅스토리 로그인 → 비교과 프로그램 참여 및 설문 완료",
            "마이페이지에서 누적 DKU 마일리지 현황 확인"
        ],
        "source_url": "https://www.dankook.ac.kr/ko/web/kor/extracurricular1",
        "effective_date": None,
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-08-31",
        "review_status": "verified",
        "related_ids": ["DKU-LIFE-EXTRA-YOUNGWOONG", "DKU-LIFE-SCHOLAR-WORK-WELFARE"],
        "keywords": ["DKU 마일리지", "영웅스토리 마일리지", "비교과 장학금"],
        "synonyms": ["마일리지 적립 방법", "마일리지 혜택"],
    },

    # ===================== H. ACADEMIC EVENTS (공식 학사일정 - P1) =====================
    {
        "id": "DKU-LIFE-EVENT-2027-REG1-CHEONAN",
        "type": "academic_event",
        "title": "2027학년도 1학기 1차 수강신청 (천안캠퍼스)",
        "summary": "2027학년도 1학기 천안캠퍼스 1차 수강신청 예정일입니다. 세부 시간대와 학년별 일정은 종합강의시간표 공지를 확인하세요.",
        "audience": ["enrolled", "returning", "graduating", "graduate"],
        "campus": "cheonan",
        "cost": "해당 없음",
        "post_graduation_available": False,
        "department": "교무처 학사팀",
        "conditions": ["단국대학교 수강신청 시스템 이용"],
        "exceptions": ["세부 일정은 학사 사정에 따라 변경될 수 있으므로 공식 학사공지 재확인 필수"],
        "required_documents": [],
        "application_steps": ["단국대학교 수강신청 안내 페이지에서 학년별 일정 및 시간표 확인"],
        "source_url": "https://www.dankook.ac.kr/-452",
        "effective_date": "2027-02-02",
        "event_date": "2027-02-02",
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-03-15",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-2-ARTICLE-4", "DKU-2-1-1-ARTICLE-31"],
        "keywords": ["수강신청", "2027 1학기", "천안캠퍼스", "학사일정"],
        "synonyms": ["천안 수강신청 날짜"],
    },
    {
        "id": "DKU-LIFE-EVENT-2027-REG1-JUKJEON",
        "type": "academic_event",
        "title": "2027학년도 1학기 1차 수강신청 (죽전캠퍼스)",
        "summary": "2027학년도 1학기 죽전캠퍼스 1차 수강신청 예정일입니다. 세부 시간대와 학년별 일정은 종합강의시간표 공지를 확인하세요.",
        "audience": ["enrolled", "returning", "graduating", "graduate"],
        "campus": "jukjeon",
        "cost": "해당 없음",
        "post_graduation_available": False,
        "department": "교무처 학사팀",
        "conditions": ["단국대학교 수강신청 시스템 이용"],
        "exceptions": ["세부 일정은 학사 사정에 따라 변경될 수 있으므로 공식 학사공지 재확인 필수"],
        "required_documents": [],
        "application_steps": ["단국대학교 수강신청 안내 페이지에서 학년별 일정 및 시간표 확인"],
        "source_url": "https://www.dankook.ac.kr/-452",
        "effective_date": "2027-02-03",
        "event_date": "2027-02-03",
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-03-15",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-2-ARTICLE-4", "DKU-2-1-1-ARTICLE-31"],
        "keywords": ["수강신청", "2027 1학기", "죽전캠퍼스", "학사일정"],
        "synonyms": ["죽전 수강신청 날짜"],
    },
    {
        "id": "DKU-LIFE-EVENT-2027-REG-EXCHANGE",
        "type": "academic_event",
        "title": "2027학년도 1학기 캠퍼스 교류 수강신청",
        "summary": "2027학년도 1학기 죽전·천안 캠퍼스 간 교류 수강신청 예정일입니다.",
        "audience": ["enrolled", "returning", "graduating"],
        "campus": "both",
        "cost": "해당 없음",
        "post_graduation_available": False,
        "department": "교무처 학사팀",
        "conditions": ["캠퍼스 간 교류 수강신청 기준 충족"],
        "exceptions": ["세부 일정은 공식 학사공지 재확인 필수"],
        "required_documents": [],
        "application_steps": ["단국대학교 수강신청 안내 페이지에서 교류 수강신청 절차 확인"],
        "source_url": "https://www.dankook.ac.kr/-452",
        "effective_date": "2027-02-04",
        "event_date": "2027-02-04",
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-03-15",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-2-ARTICLE-4"],
        "keywords": ["캠퍼스 교류 수강신청", "학사일정", "2027 1학기"],
        "synonyms": ["타캠퍼스 수강신청"],
    },
    {
        "id": "DKU-LIFE-EVENT-2027-SEM1-START",
        "type": "academic_event",
        "title": "2027학년도 1학기 개강일",
        "summary": "2027학년도 1학기 공식 개강일(2027년 3월 2일 화요일)입니다. 개강 이후 휴학 시 등록금 납부 규정이 적용되므로 주의하세요.",
        "audience": ["freshman", "enrolled", "returning", "graduating", "graduate"],
        "campus": "both",
        "cost": "해당 없음",
        "post_graduation_available": False,
        "department": "교무처 학사팀",
        "conditions": ["2027학년도 학사력 기준"],
        "exceptions": ["수강정정 및 세부 학사일정은 단국대 홈페이지 학사일정 공지 확인"],
        "required_documents": [],
        "application_steps": ["개강 전 수강신청·등록금 납부·복학 승인 완료 여부 점검"],
        "source_url": "https://www.dankook.ac.kr/",
        "effective_date": "2027-03-02",
        "event_date": "2027-03-02",
        "collected_at": COLLECTED_AT,
        "last_verified_at": VERIFIED_AT,
        "expires_at": "2027-04-01",
        "review_status": "verified",
        "related_ids": ["DKU-2-1-1-ARTICLE-5", "DKU-LIFE-GUIDE-LEAVE"],
        "keywords": ["개강일", "2027학년도 1학기", "학사일정"],
        "synonyms": ["2027 1학기 개강", "언제 개강"],
    },
]


def build_recent_addenda() -> list[dict[str, Any]]:
    """Extract real 2024~2026 addenda from parsed_addenda.json for the Revisions page."""
    src = PROCESSED_DIR / "parsed_addenda.json"
    if not src.exists():
        return []
    addenda = json.loads(src.read_text(encoding="utf-8"))
    regs = {
        r["id"]: r
        for r in json.loads((PROCESSED_DIR / "parsed_regulations.json").read_text(encoding="utf-8"))
    }
    date_re = re.compile(r"(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})")
    recent: list[dict[str, Any]] = []
    for item in addenda:
        m = date_re.search(item.get("header", ""))
        if not m:
            continue
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if y < 2024:
            continue
        iso = f"{y:04d}-{mo:02d}-{d:02d}"
        reg = regs.get(item["regulation_id"], {})
        recent.append(
            {
                "id": item["id"],
                "regulation_id": item["regulation_id"],
                "regulation_name": reg.get("regulation_name", item["regulation_id"]),
                "audience": reg.get("audience", "undergraduate"),
                "date": iso,
                "header": item["header"],
                "text": item["text"],
                "page_start": item["page_start"],
                "source_url": "https://rule.dankook.ac.kr/",
            }
        )
    recent.sort(key=lambda x: (x["date"], x["regulation_id"]), reverse=True)
    return recent


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    PUBLIC_KB_DIR.mkdir(parents=True, exist_ok=True)

    (PUBLIC_KB_DIR / "life_items.json").write_text(
        json.dumps(LIFE_ITEMS, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    recent_addenda = build_recent_addenda()
    (PUBLIC_KB_DIR / "addenda_recent.json").write_text(
        json.dumps(recent_addenda, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    by_type: dict[str, int] = {}
    for item in LIFE_ITEMS:
        by_type[item["type"]] = by_type.get(item["type"], 0) + 1
    print(f"Built life_items.json: {len(LIFE_ITEMS)} items ({by_type})")
    print(f"Built addenda_recent.json: {len(recent_addenda)} recent (2024~2026) official addenda")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
