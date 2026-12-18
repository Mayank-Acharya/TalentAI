import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { STATIC_UI_PHRASES } from './staticPhrases';

export interface UILanguage {
  code: string;
  name: string;
  nativeName: string;
  flag: string;
  speechLocale: string;
  rtl: boolean;
}

export const UI_LANGUAGES: UILanguage[] = [
  { code: 'en', name: 'English', nativeName: 'English', flag: '🇺🇸', speechLocale: 'en-US', rtl: false },
  { code: 'es', name: 'Spanish', nativeName: 'Español', flag: '🇪🇸', speechLocale: 'es-ES', rtl: false },
  { code: 'fr', name: 'French', nativeName: 'Français', flag: '🇫🇷', speechLocale: 'fr-FR', rtl: false },
  { code: 'de', name: 'German', nativeName: 'Deutsch', flag: '🇩🇪', speechLocale: 'de-DE', rtl: false },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', flag: '🇧🇷', speechLocale: 'pt-BR', rtl: false },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', flag: '🇮🇳', speechLocale: 'hi-IN', rtl: false },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', flag: '🇯🇵', speechLocale: 'ja-JP', rtl: false },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', flag: '🇸🇦', speechLocale: 'ar-SA', rtl: true },
  { code: 'zh', name: 'Chinese', nativeName: '中文', flag: '🇨🇳', speechLocale: 'zh-CN', rtl: false },
  { code: 'ko', name: 'Korean', nativeName: '한국어', flag: '🇰🇷', speechLocale: 'ko-KR', rtl: false },
];

type TranslationDict = Record<string, string>;

const DICTIONARIES: Record<string, TranslationDict> = {
  en: {
    'nav.dashboard': 'Dashboard',
    'nav.interviews': 'Interviews',
    'nav.candidates': 'Candidates',
    'nav.resumeParser': 'Resume Parser',
    'nav.billing': 'Billing',
    'nav.settings': 'Settings',
    'nav.practiceBank': 'Practice Bank',
    'nav.tracker': 'Solved & Calendar Tracker',
    'nav.arena': '1v1 Arena & Leaderboard',
    'nav.reviews': 'Performance & Reviews',
    'nav.plans': 'Plans & Student Pass',
    'nav.signOut': 'Sign Out',
    'nav.language': 'Interface Language',
    'nora.title': 'Nora AI Interviewer',
    'nora.speaking': 'Nora is speaking...',
    'nora.listening': 'Listening to you...',
    'nora.thinking': 'Nora is analyzing...',
    'nora.ready': 'Nora AI Ready',
    'nora.speakBtn': 'Speak Answer',
    'nora.stopMic': 'Stop Listening',
    'nora.askHint': 'Ask Nora for clarification',
    'nora.copilotTitle': 'Ask Nora AI Copilot',
    'nora.copilotPlaceholder': 'Ask Nora to rank candidates, spot risks, or explain scores...',
    'nora.coachTitle': 'Nora AI Mock Coach',
    'session.welcome': 'Welcome Candidate',
    'session.systemCheck': 'System Check & Verification',
    'session.selectLang': 'Preferred Interview Language',
    'session.enableCam': 'Enable Camera & Mic',
    'session.start': 'Start Assessment',
    'session.submit': 'Submit Interview ✓',
    'session.saveNext': 'Save & Next Question →',
    'session.prev': 'Previous Question',
    'session.saveSolution': 'Save Solution',
    'session.completeTitle': 'Interview Complete!',
    'session.completeSub': 'Thank you for participating. Your answers, Nora AI interview transcript, and recordings have been securely submitted.',
    'billing.title': 'Subscription & Payments',
    'billing.subtitle': 'Global multilingual AI interviewing & Nora AI voice minutes via UPI or International Stripe.',
  },
  es: {
    'nav.dashboard': 'Panel',
    'nav.interviews': 'Entrevistas',
    'nav.candidates': 'Candidatos',
    'nav.resumeParser': 'Analizador CV',
    'nav.billing': 'Facturación',
    'nav.settings': 'Configuración',
    'nav.practiceBank': 'Banco de Práctica',
    'nav.tracker': 'Calendario y Rachas',
    'nav.arena': 'Arena 1v1 y Ranking',
    'nav.reviews': 'Rendimiento y Reseñas',
    'nav.plans': 'Planes y Pase Estudiantil',
    'nav.signOut': 'Cerrar Sesión',
    'nav.language': 'Idioma de la Interfaz',
    'nora.title': 'Nora AI Entrevistadora',
    'nora.speaking': 'Nora está hablando...',
    'nora.listening': 'Escuchándote...',
    'nora.thinking': 'Nora está analizando...',
    'nora.ready': 'Nora AI Lista',
    'nora.speakBtn': 'Responder por Voz',
    'nora.stopMic': 'Detener Micrófono',
    'nora.askHint': 'Pedir aclaración a Nora',
    'nora.copilotTitle': 'Copiloto Nora AI',
    'nora.copilotPlaceholder': 'Pide a Nora comparar candidatos o resumir evaluaciones...',
    'nora.coachTitle': 'Coach Simulador Nora AI',
    'session.welcome': 'Bienvenido Candidato',
    'session.systemCheck': 'Verificación del Sistema y Idioma',
    'session.selectLang': 'Idioma Preferido de la Entrevista',
    'session.enableCam': 'Activar Cámara y Micrófono',
    'session.start': 'Iniciar Evaluación',
    'session.submit': 'Enviar Entrevista ✓',
    'session.saveNext': 'Guardar y Siguiente →',
    'session.prev': 'Pregunta Anterior',
    'session.saveSolution': 'Guardar Solución',
    'session.completeTitle': '¡Entrevista Completada!',
    'session.completeSub': 'Gracias por participar. Tus respuestas, transcripción de Nora AI y grabaciones han sido enviadas.',
    'billing.title': 'Suscripción y Pagos',
    'billing.subtitle': 'Entrevistas multilingües con voz Nora AI mediante UPI o Stripe Internacional.',
  },
  fr: {
    'nav.dashboard': 'Tableau de bord',
    'nav.interviews': 'Entretiens',
    'nav.candidates': 'Candidats',
    'nav.resumeParser': 'Analyseur CV',
    'nav.billing': 'Facturation',
    'nav.settings': 'Paramètres',
    'nav.practiceBank': 'Banque d’exercices',
    'nav.tracker': 'Calendrier & Séries',
    'nav.arena': 'Arène 1v1 & Classement',
    'nav.reviews': 'Performances & Avis',
    'nav.plans': 'Forfaits & Pass Étudiant',
    'nav.signOut': 'Déconnexion',
    'nav.language': 'Langue de l’interface',
    'nora.title': 'Nora AI Intervieweuse',
    'nora.speaking': 'Nora parle...',
    'nora.listening': 'À votre écoute...',
    'nora.thinking': 'Nora analyse...',
    'nora.ready': 'Nora AI Prête',
    'nora.speakBtn': 'Répondre à l’oral',
    'nora.stopMic': 'Arrêter le micro',
    'nora.askHint': 'Demander une précision',
    'nora.copilotTitle': 'Copilote Recruteur Nora AI',
    'nora.copilotPlaceholder': 'Demandez à Nora de classer les candidats ou expliquer un score...',
    'nora.coachTitle': 'Coach Entretien Nora AI',
    'session.welcome': 'Bienvenue Candidat',
    'session.systemCheck': 'Vérification Système & Langue',
    'session.selectLang': 'Langue d’entretien préférée',
    'session.enableCam': 'Activer Caméra & Micro',
    'session.start': 'Démarrer l’Évaluation',
    'session.submit': 'Soumettre l’Entretien ✓',
    'session.saveNext': 'Enregistrer & Suivant →',
    'session.prev': 'Question Précédente',
    'session.saveSolution': 'Enregistrer la Solution',
    'session.completeTitle': 'Entretien Terminé !',
    'session.completeSub': 'Merci ! Vos réponses, la transcription Nora AI et vos vidéos ont été envoyées.',
    'billing.title': 'Abonnement & Paiements',
    'billing.subtitle': 'Entretiens multilingues et minutes vocales Nora AI via UPI ou Stripe.',
  },
  de: {
    'nav.dashboard': 'Übersicht',
    'nav.interviews': 'Interviews',
    'nav.candidates': 'Kandidaten',
    'nav.resumeParser': 'Lebenslauf-Parser',
    'nav.billing': 'Abrechnung',
    'nav.settings': 'Einstellungen',
    'nav.practiceBank': 'Übungsbank',
    'nav.tracker': 'Kalender & Streak',
    'nav.arena': '1v1 Arena & Rangliste',
    'nav.reviews': 'Leistung & Reviews',
    'nav.plans': 'Tarife & Studenten-Pass',
    'nav.signOut': 'Abmelden',
    'nav.language': 'Oberflächensprache',
    'nora.title': 'Nora AI Interviewerin',
    'nora.speaking': 'Nora spricht...',
    'nora.listening': 'Hört zu...',
    'nora.thinking': 'Nora analysiert...',
    'nora.ready': 'Nora AI Bereit',
    'nora.speakBtn': 'Per Sprache antworten',
    'nora.stopMic': 'Mikrofon stoppen',
    'nora.askHint': 'Nora um Klärung bitten',
    'nora.copilotTitle': 'Nora AI Recruiter-Copilot',
    'nora.copilotPlaceholder': 'Fragen Sie Nora nach Top-Kandidaten oder Risikohinweisen...',
    'nora.coachTitle': 'Nora AI Übungscoach',
    'session.welcome': 'Willkommen Kandidat',
    'session.systemCheck': 'Systemprüfung & Sprache',
    'session.selectLang': 'Bevorzugte Interviewsprache',
    'session.enableCam': 'Kamera & Mikro aktivieren',
    'session.start': 'Assessment starten',
    'session.submit': 'Interview abgeben ✓',
    'session.saveNext': 'Speichern & Weiter →',
    'session.prev': 'Vorherige Frage',
    'session.saveSolution': 'Lösung speichern',
    'session.completeTitle': 'Interview abgeschlossen!',
    'session.completeSub': 'Vielen Dank. Ihre Antworten, das Nora-Transkript und Aufnahmen wurden gesendet.',
    'billing.title': 'Abonnement & Zahlungen',
    'billing.subtitle': 'Mehrsprachige KI-Interviews & Nora AI Sprachminuten über UPI oder Stripe.',
  },
  pt: {
    'nav.dashboard': 'Painel',
    'nav.interviews': 'Entrevistas',
    'nav.candidates': 'Candidatos',
    'nav.resumeParser': 'Analisador de CV',
    'nav.billing': 'Assinatura',
    'nav.settings': 'Configurações',
    'nav.practiceBank': 'Banco de Prática',
    'nav.tracker': 'Calendário e Sequência',
    'nav.arena': 'Arena 1v1 e Ranking',
    'nav.reviews': 'Desempenho',
    'nav.plans': 'Planos e Passe Estudante',
    'nav.signOut': 'Sair',
    'nav.language': 'Idioma da Interface',
    'nora.title': 'Nora AI Entrevistadora',
    'nora.speaking': 'Nora está falando...',
    'nora.listening': 'Ouvindo você...',
    'nora.thinking': 'Nora está analisando...',
    'nora.ready': 'Nora AI Pronta',
    'nora.speakBtn': 'Responder por Voz',
    'nora.stopMic': 'Parar Microfone',
    'nora.askHint': 'Pedir esclarecimento',
    'nora.copilotTitle': 'Copiloto Nora AI',
    'nora.copilotPlaceholder': 'Peça à Nora para comparar candidatos ou resumir notas...',
    'nora.coachTitle': 'Coach Simulador Nora AI',
    'session.welcome': 'Bem-vindo Candidato',
    'session.systemCheck': 'Verificação do Sistema e Idioma',
    'session.selectLang': 'Idioma da Entrevista',
    'session.enableCam': 'Ativar Câmera e Microfone',
    'session.start': 'Iniciar Avaliação',
    'session.submit': 'Enviar Entrevista ✓',
    'session.saveNext': 'Salvar e Próxima →',
    'session.prev': 'Questão Anterior',
    'session.saveSolution': 'Salvar Solução',
    'session.completeTitle': 'Entrevista Concluída!',
    'session.completeSub': 'Obrigado! Suas respostas e transcrição com a Nora AI foram enviadas.',
    'billing.title': 'Assinatura e Pagamentos',
    'billing.subtitle': 'Entrevistas multilíngues com voz Nora AI via UPI ou Stripe.',
  },
  hi: {
    'nav.dashboard': 'डैशबोर्ड',
    'nav.interviews': 'इंटरव्यू',
    'nav.candidates': 'उम्मीदवार',
    'nav.resumeParser': 'रिज़्यूमे पार्सर',
    'nav.billing': 'बिलिंग व प्लान',
    'nav.settings': 'सेटिंग्स',
    'nav.practiceBank': 'प्रैक्टिस बैंक',
    'nav.tracker': 'कैलेंडर ट्रैकर',
    'nav.arena': '1v1 एरीना और रैंक',
    'nav.reviews': 'प्रदर्शन और समीक्षा',
    'nav.plans': 'स्टूडेंट पास व प्लान',
    'nav.signOut': 'लॉग आउट',
    'nav.language': 'भाषा चुनें',
    'nora.title': 'नोरा AI इंटरव्यूअर',
    'nora.speaking': 'नोरा बोल रही है...',
    'nora.listening': 'आपकी बात सुन रही है...',
    'nora.thinking': 'नोरा विश्लेषण कर रही है...',
    'nora.ready': 'नोरा AI तैयार है',
    'nora.speakBtn': 'बोलकर उत्तर दें',
    'nora.stopMic': 'माइक बंद करें',
    'nora.askHint': 'नोरा से स्पष्टीकरण पूछें',
    'nora.copilotTitle': 'नोरा AI रिक्रूटर कोपायलट',
    'nora.copilotPlaceholder': 'नोरा से उम्मीदवारों की तुलना या स्कोर सारांश पूछें...',
    'nora.coachTitle': 'नोरा AI मॉक कोच',
    'session.welcome': 'स्वागत है',
    'session.systemCheck': 'सिस्टम जांच व भाषा चयन',
    'session.selectLang': 'इंटरव्यू की भाषा चुनें',
    'session.enableCam': 'कैमरा और माइक चालू करें',
    'session.start': 'मूल्यांकन शुरू करें',
    'session.submit': 'इंटरव्यू सबमिट करें ✓',
    'session.saveNext': 'सेव करें और आगे बढ़ें →',
    'session.prev': 'पिछला प्रश्न',
    'session.saveSolution': 'कोड सेव करें',
    'session.completeTitle': 'इंटरव्यू पूरा हुआ!',
    'session.completeSub': 'धन्यवाद! आपके उत्तर, नोरा AI ट्रांसक्रिप्ट और वीडियो सुरक्षित सबमिट हो गए हैं।',
    'billing.title': 'सब्सक्रिप्शन और भुगतान',
    'billing.subtitle': 'UPI और अंतर्राष्ट्रीय Stripe के साथ बहुभाषी नोरा AI इंटरव्यू प्लान।',
  },
  ja: {
    'nav.dashboard': 'ダッシュボード',
    'nav.interviews': '面接管理',
    'nav.candidates': '候補者一覧',
    'nav.resumeParser': '履歴書AI解析',
    'nav.billing': 'プラン・請求',
    'nav.settings': '設定',
    'nav.practiceBank': '練習問題集',
    'nav.tracker': '学習カレンダー',
    'nav.arena': '1v1 アリーナ',
    'nav.reviews': '成績・評価',
    'nav.plans': 'プラン一覧',
    'nav.signOut': 'ログアウト',
    'nav.language': '表示言語',
    'nora.title': 'Nora AI 面接官',
    'nora.speaking': 'Noraが話しています...',
    'nora.listening': '音声を聞き取り中...',
    'nora.thinking': 'Noraが分析中...',
    'nora.ready': 'Nora AI 待機中',
    'nora.speakBtn': '音声で回答する',
    'nora.stopMic': 'マイク停止',
    'nora.askHint': 'Noraに質問する',
    'nora.copilotTitle': 'Nora AI 採用コパイロット',
    'nora.copilotPlaceholder': '上位候補者の比較やスコアの理由をNoraに質問...',
    'nora.coachTitle': 'Nora AI 模擬面接コーチ',
    'session.welcome': 'ようこそ',
    'session.systemCheck': 'システム確認と言語選択',
    'session.selectLang': '面接で使用する言語',
    'session.enableCam': 'カメラ・マイクを有効化',
    'session.start': '評価を開始する',
    'session.submit': '面接を提出する ✓',
    'session.saveNext': '保存して次の問題へ →',
    'session.prev': '前の問題',
    'session.saveSolution': '解答を保存',
    'session.completeTitle': '面接が完了しました！',
    'session.completeSub': 'ご参加ありがとうございます。解答・Nora AI対話記録・録画が送信されました。',
    'billing.title': 'サブスクリプション管理',
    'billing.subtitle': '多言語対応・Nora AI音声面接プラン (Stripe / UPI対応)',
  },
  ar: {
    'nav.dashboard': 'لوحة التحكم',
    'nav.interviews': 'المقابلات',
    'nav.candidates': 'المرشحون',
    'nav.resumeParser': 'محلل السيرة الذاتية',
    'nav.billing': 'الفوترة والخطط',
    'nav.settings': 'الإعدادات',
    'nav.practiceBank': 'بنك التدريب',
    'nav.tracker': 'متتبع الإنجاز',
    'nav.arena': 'تحدي 1 ضد 1',
    'nav.reviews': 'الأداء والتقييمات',
    'nav.plans': 'الخطط واشتراك الطلاب',
    'nav.signOut': 'تسجيل الخروج',
    'nav.language': 'لغة الواجهة',
    'nora.title': 'نورا AI - المحاورة الذكية',
    'nora.speaking': 'نورا تتحدث الآن...',
    'nav.ready': 'جاهز',
    'nora.listening': 'جاري الاستماع إليك...',
    'nora.thinking': 'نورا تحلل إجابتك...',
    'nora.ready': 'نورا AI جاهزة',
    'nora.speakBtn': 'تحدث بالإجابة',
    'nora.stopMic': 'إيقاف الميكروفون',
    'nora.askHint': 'اسأل نورا للتوضيح',
    'nora.copilotTitle': 'مساعد التوظيف نورا AI',
    'nora.copilotPlaceholder': 'اطلب من نورا مقارنة المرشحين أو تلخيص التقييمات...',
    'nora.coachTitle': 'مدرب المقابلات نورا AI',
    'session.welcome': 'مرحباً بالمرشح',
    'session.systemCheck': 'فحص النظام واختيار اللغة',
    'session.selectLang': 'لغة المقابلة المفضلة',
    'session.enableCam': 'تفعيل الكاميرا والميكروفون',
    'session.start': 'ابدأ التقييم',
    'session.submit': 'إنهاء وإرسال المقابلة ✓',
    'session.saveNext': 'حفظ والسؤال التالي ←',
    'session.prev': 'السؤال السابق',
    'session.saveSolution': 'حفظ الحل',
    'session.completeTitle': 'اكتملت المقابلة!',
    'session.completeSub': 'شكراً لمشاركتك. تم إرسال إجاباتك وسجل المحادثة مع نورا AI بنجاح.',
    'billing.title': 'الاشتراكات والمدفوعات',
    'billing.subtitle': 'خطط المقابلات الدولية متعددة اللغات ودقائق نورا AI الصوتية.',
  },
  zh: {
    'nav.dashboard': '仪表盘',
    'nav.interviews': '面试管理',
    'nav.candidates': '候选人',
    'nav.resumeParser': '简历智能解析',
    'nav.billing': '订阅与账单',
    'nav.settings': '系统设置',
    'nav.practiceBank': '刷题练习库',
    'nav.tracker': '刷题日历追踪',
    'nav.arena': '1v1 竞技场',
    'nav.reviews': '表现与评估',
    'nav.plans': '套餐与学生通行证',
    'nav.signOut': '退出登录',
    'nav.language': '界面语言',
    'nora.title': 'Nora AI 面试官',
    'nora.speaking': 'Nora 正在发言...',
    'nora.listening': '正在聆听您的回答...',
    'nora.thinking': 'Nora 正在分析代码与思路...',
    'nora.ready': 'Nora AI 已就绪',
    'nora.speakBtn': '语音回答',
    'nora.stopMic': '停止录音',
    'nora.askHint': '向 Nora 确认题意',
    'nora.copilotTitle': 'Nora AI 招聘副驾驶',
    'nora.copilotPlaceholder': '让 Nora 对比候选人或解读评估分数...',
    'nora.coachTitle': 'Nora AI 模拟面试教练',
    'session.welcome': '欢迎候选人',
    'session.systemCheck': '设备检测与语言设置',
    'session.selectLang': '首选面试语言',
    'session.enableCam': '开启摄像头与麦克风',
    'session.start': '开始技术评估',
    'session.submit': '提交完整面试 ✓',
    'session.saveNext': '保存并下一题 →',
    'session.prev': '上一题',
    'session.saveSolution': '保存代码方案',
    'session.completeTitle': '面试已完成！',
    'session.completeSub': '感谢参与！您的代码、Nora AI 面试对话与视频已安全提交。',
    'billing.title': '订阅与全球支付',
    'billing.subtitle': '支持多语言 AI 面试与 Nora AI 语音分钟数套餐（Stripe / UPI）。',
  },
  ko: {
    'nav.dashboard': '대시보드',
    'nav.interviews': '면접 템플릿',
    'nav.candidates': '지원자 관리',
    'nav.resumeParser': '이력서 AI 분석',
    'nav.billing': '결제 및 플랜',
    'nav.settings': '설정',
    'nav.practiceBank': '코딩 연습 문제',
    'nav.tracker': '풀이 캘린더',
    'nav.arena': '1v1 코딩 아레나',
    'nav.reviews': '성과 및 리뷰',
    'nav.plans': '학생 패스 & 요금제',
    'nav.signOut': '로그아웃',
    'nav.language': '언어 설정',
    'nora.title': 'Nora AI 면접관',
    'nora.speaking': 'Nora가 말하고 있습니다...',
    'nora.listening': '음성을 듣고 있습니다...',
    'nora.thinking': 'Nora가 분석 중입니다...',
    'nora.ready': 'Nora AI 준비 완료',
    'nora.speakBtn': '음성으로 답변',
    'nora.stopMic': '마이크 중지',
    'nora.askHint': 'Nora에게 질문하기',
    'nora.copilotTitle': 'Nora AI 채용 코파일럿',
    'nora.copilotPlaceholder': '후보자 비교 또는 점수 분석을 요청하세요...',
    'nora.coachTitle': 'Nora AI 모의면접 코치',
    'session.welcome': '환영합니다',
    'session.systemCheck': '시스템 확인 및 언어 선택',
    'session.selectLang': '선호하는 면접 언어',
    'session.enableCam': '카메라 및 마이크 활성화',
    'session.start': '평가 시작하기',
    'session.submit': '면접 제출하기 ✓',
    'session.saveNext': '저장 및 다음 문제 →',
    'session.prev': '이전 문제',
    'session.saveSolution': '코드 저장',
    'session.completeTitle': '면접이 완료되었습니다!',
    'session.completeSub': '수고하셨습니다. 답안, Nora AI 대화 기록 및 녹화 영상이 안전하게 제출되었습니다.',
    'billing.title': '구독 및 결제',
    'billing.subtitle': '다국어 AI 면접 및 Nora AI 음성 면접 플랜 (Stripe / UPI 지원).',
  },
};

interface I18nContextType {
  lang: string;
  langConfig: UILanguage;
  setLang: (code: string) => void;
  t: (key: string, fallback?: string) => string;
  isTranslatingUI: boolean;
}

const I18nContext = createContext<I18nContextType>({
  lang: 'en',
  langConfig: UI_LANGUAGES[0],
  setLang: () => {},
  t: (k, f) => f || k,
  isTranslatingUI: false,
});

const UI_CACHE_STORAGE_KEY = 'talentai_i18n_v4';
const QUESTION_CACHE_STORAGE_KEY = 'talentai_qtr_v5';

const uiMemoryCache = new Map<string, string>();
const uiLowerLookup = new Map<string, string>();
const questionMemoryCache = new Map<string, any>();

// Module-level persistent DOM original tracking (NEVER reset on language switch!)
const origTextMap = new WeakMap<Text, string>();
const appliedTextMap = new WeakMap<Text, string>();
const trackedNodes = new Set<Text>();
const origPhMap = new WeakMap<Element, string>();
const appliedPhMap = new WeakMap<Element, string>();
const trackedEls = new Set<Element>();
const knownTranslatedStrings = new Set<string>();

function setCachedTranslation(langCode: string, orig: string, translated: string) {
  const cleanOrig = orig.trim();
  const cleanTr = translated.trim();
  if (!cleanOrig || !cleanTr) return;
  uiMemoryCache.set(`${langCode}::${cleanOrig}`, cleanTr);
  uiLowerLookup.set(`${langCode}::${cleanOrig.toLowerCase()}`, cleanTr);
  if (cleanTr.toLowerCase() !== cleanOrig.toLowerCase()) {
    knownTranslatedStrings.add(cleanTr);
  }
}

function getCachedTranslation(langCode: string, orig: string): string | undefined {
  const clean = orig.trim();
  return uiMemoryCache.get(`${langCode}::${clean}`) || uiLowerLookup.get(`${langCode}::${clean.toLowerCase()}`);
}

// Pre-seed built-in 0ms static phrases + non-English DICTIONARIES values
(() => {
  try {
    for (const [langCode, map] of Object.entries(STATIC_UI_PHRASES)) {
      for (const [enText, trText] of Object.entries(map)) {
        setCachedTranslation(langCode, enText, trText);
      }
    }
    for (const [langCode, dict] of Object.entries(DICTIONARIES)) {
      if (langCode === 'en') continue;
      for (const [key, val] of Object.entries(dict)) {
        const enVal = DICTIONARIES.en[key];
        if (val && typeof val === 'string' && (!enVal || val.trim() !== enVal.trim())) {
          knownTranslatedStrings.add(val.trim());
        }
      }
    }
  } catch {}
})();

function restoreAllEnglishDOM() {
  trackedNodes.forEach((node) => {
    if (!node.isConnected) {
      trackedNodes.delete(node);
      return;
    }
    const orig = origTextMap.get(node);
    if (orig !== undefined && node.nodeValue !== orig) {
      node.nodeValue = orig;
    }
    appliedTextMap.delete(node);
  });
  trackedEls.forEach((el) => {
    if (!el.isConnected) {
      trackedEls.delete(el);
      return;
    }
    const origPh = origPhMap.get(el);
    if (origPh !== undefined && el.getAttribute('placeholder') !== origPh) {
      el.setAttribute('placeholder', origPh);
    }
    appliedPhMap.delete(el);
  });
}

// Hydrate persistent translation caches on startup & purge old v1/v2 stale caches
(() => {
  try {
    localStorage.removeItem('talentai_i18n_v1');
    localStorage.removeItem('talentai_qtr_v1');
    localStorage.removeItem('talentai_i18n_v2');
    localStorage.removeItem('talentai_qtr_v2');
    localStorage.removeItem('talentai_i18n_v3');
    localStorage.removeItem('talentai_qtr_v3');
    localStorage.removeItem('talentai_qtr_v4');
    const rawUi = localStorage.getItem(UI_CACHE_STORAGE_KEY);
    if (rawUi) {
      const obj = JSON.parse(rawUi);
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'string') {
            const sep = k.indexOf('::');
            if (sep > 0) {
              setCachedTranslation(k.slice(0, sep), k.slice(sep + 2), v);
            }
          }
        }
      }
    }
    const rawQ = localStorage.getItem(QUESTION_CACHE_STORAGE_KEY);
    if (rawQ) {
      const obj = JSON.parse(rawQ);
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          questionMemoryCache.set(k, v);
        }
      }
    }
  } catch {}
})();

function persistUiCache() {
  try {
    const entries = Array.from(uiMemoryCache.entries()).slice(-1800);
    localStorage.setItem(UI_CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {}
}

function persistQuestionCache() {
  try {
    const entries = Array.from(questionMemoryCache.entries()).slice(-120);
    localStorage.setItem(QUESTION_CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {}
}

export async function translateStructuredProblemAPI(params: {
  cacheKey?: string;
  title?: string;
  text: string;
  oneLiner?: string;
  examples?: any;
  constraints?: any;
  optimalApproach?: string;
  targetLanguage: string;
}) {
  const lang = params.targetLanguage || 'en';
  if (lang === 'en') {
    return {
      title: params.title || '',
      text: params.text,
      oneLiner: params.oneLiner || '',
      examples: params.examples || [],
      constraints: params.constraints || [],
      optimalApproach: params.optimalApproach || '',
      language: 'en',
    };
  }

  const contentSig = `${(params.text || '').length}::${(params.text || '').slice(0, 40)}`;
  const key = `${lang}::${params.cacheKey || (params.title || '').slice(0, 60)}::${contentSig}`;
  if (questionMemoryCache.has(key)) {
    return questionMemoryCache.get(key);
  }

  const res = await fetch('/api/nora/translate-question', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (res.ok && data?.text && (data.usedAI === true || data.text !== params.text)) {
    questionMemoryCache.set(key, data);
    persistQuestionCache();
    return data;
  }
  return params;
}

const SKIP_SELECTOR =
  'script, style, noscript, code, pre, svg, textarea, .monaco-editor, .cm-editor, [data-no-translate="true"], [contenteditable="true"]';

function shouldSkipText(raw: string): boolean {
  const s = raw.trim();
  if (!s || s.length < 2 || s.length > 500) return true;
  if (/^[\d\s.,:%$₹€£¥+\-\/()×•·#|~=>*!?\[\]{}]+$/.test(s)) return true;
  if (/\S+@\S+\.\S+/.test(s)) return true;
  if (/^(https?:\/\/|localhost:|mailto:|tel:)/i.test(s)) return true;
  if (/^(C\+\+17|C\+\+|Python\s*3?|Java\s*\d*|JavaScript|TypeScript|C#|Go|Rust|SQL|HTML5?|CSS3?|JSON|XML|YAML|API|PDF|DOCX|TXT|AI|ML|NLP|UI|UX|SaaS|UPI|Stripe|LeetCode|Codeforces|GitHub|LinkedIn|TalentAI|Nora|Nora AI|O\([^)]+\))$/i.test(s)) {
    return true;
  }
  return false;
}

function splitWhitespace(raw: string): { lead: string; core: string; trail: string } {
  const m = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
  return {
    lead: m?.[1] || '',
    core: m?.[2] || raw,
    trail: m?.[3] || '',
  };
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<string>(() => {
    try {
      return localStorage.getItem('talentai_ui_lang') || 'en';
    } catch {
      return 'en';
    }
  });
  const [isTranslatingUI, setIsTranslatingUI] = useState(false);

  const langConfig = UI_LANGUAGES.find((l) => l.code === lang) || UI_LANGUAGES[0];

  useEffect(() => {
    try {
      localStorage.setItem('talentai_ui_lang', langConfig.code);
      document.documentElement.lang = langConfig.code;
      document.documentElement.dir = langConfig.rtl ? 'rtl' : 'ltr';
    } catch {}
  }, [langConfig]);

  // Global React-safe live DOM text & placeholder translator
  useEffect(() => {
    const activeLang = langConfig.code;
    const inFlightTexts = new Set<string>();
    let activeRequests = 0;

    let cancelled = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let isMutatingInternally = false;

    const getRoot = () => document.getElementById('app-i18n-root') || document.body;

    const restoreEnglish = () => {
      isMutatingInternally = true;
      try {
        restoreAllEnglishDOM();
      } finally {
        isMutatingInternally = false;
      }
    };

    const isElementNearViewport = (el: Element): boolean => {
      try {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
        return rect.bottom >= -200 && rect.top <= (window.innerHeight || 900) + 400;
      } catch {
        return true;
      }
    };

    const collectAndTranslate = async () => {
      if (cancelled) return;
      const root = getRoot();
      if (!root) return;

      if (activeLang === 'en') {
        restoreEnglish();
        setIsTranslatingUI(false);
        return;
      }

      const nodesToApply: Array<{ node: Text; orig: string; core: string; lead: string; trail: string }> = [];
      const phToApply: Array<{ el: Element; orig: string }> = [];
      const priorityMisses = new Set<string>();
      const visibleMisses = new Set<string>();
      const offscreenMisses = new Set<string>();

      // 1. Collect placeholders FIRST (always high priority so inputs translate immediately)
      root.querySelectorAll('input[placeholder], textarea[placeholder]').forEach((el) => {
        if (el.closest('[data-no-translate="true"]')) return;
        const curPh = el.getAttribute('placeholder') || '';
        const lastPh = appliedPhMap.get(el);
        let origPh = origPhMap.get(el);
        if (origPh === undefined) {
          if (!knownTranslatedStrings.has(curPh.trim())) {
            origPh = curPh;
            origPhMap.set(el, origPh);
            trackedEls.add(el);
          } else {
            return;
          }
        } else if (lastPh !== undefined && curPh !== lastPh && curPh !== origPh && !knownTranslatedStrings.has(curPh.trim())) {
          origPh = curPh;
          origPhMap.set(el, origPh);
          appliedPhMap.delete(el);
        }
        if (!origPh || shouldSkipText(origPh)) return;
        const cacheKey = `${activeLang}::${origPh}`;
        if (!getCachedTranslation(activeLang, origPh) && !inFlightTexts.has(cacheKey)) {
          priorityMisses.add(origPh);
        }
        phToApply.push({ el, orig: origPh });
      });

      // 2. Walk text nodes
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = (node as Text).parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });

      let current: Node | null;
      while ((current = walker.nextNode())) {
        const txtNode = current as Text;
        const val = txtNode.nodeValue || '';
        const lastApplied = appliedTextMap.get(txtNode);

        let orig = origTextMap.get(txtNode);
        if (orig === undefined) {
          const { core: checkCore } = splitWhitespace(val);
          if (knownTranslatedStrings.has(checkCore)) {
            continue;
          }
          orig = val;
          origTextMap.set(txtNode, orig);
          trackedNodes.add(txtNode);
        } else if (lastApplied !== undefined && val !== lastApplied && val !== orig) {
          const { core: checkCore } = splitWhitespace(val);
          if (!knownTranslatedStrings.has(checkCore)) {
            orig = val;
            origTextMap.set(txtNode, orig);
            appliedTextMap.delete(txtNode);
          }
        }

        const { lead, core, trail } = splitWhitespace(orig);
        if (shouldSkipText(core)) continue;

        const cacheKey = `${activeLang}::${core}`;
        if (!getCachedTranslation(activeLang, core) && !inFlightTexts.has(cacheKey)) {
          const parentEl = txtNode.parentElement;
          if (parentEl && isElementNearViewport(parentEl)) {
            visibleMisses.add(core);
          } else {
            offscreenMisses.add(core);
          }
        }
        nodesToApply.push({ node: txtNode, orig, core, lead, trail });
      }

      const applyCached = () => {
        if (cancelled || activeLang === 'en') return;
        isMutatingInternally = true;
        try {
          for (const item of nodesToApply) {
            if (!item.node.isConnected) continue;
            const tr = getCachedTranslation(activeLang, item.core);
            if (tr && tr !== item.core) {
              const targetVal = `${item.lead}${tr}${item.trail}`;
              if (item.node.nodeValue !== targetVal) {
                item.node.nodeValue = targetVal;
              }
              appliedTextMap.set(item.node, targetVal);
              knownTranslatedStrings.add(tr.trim());
            }
          }
          for (const item of phToApply) {
            if (!item.el.isConnected) continue;
            const tr = getCachedTranslation(activeLang, item.orig);
            if (tr && tr !== item.orig) {
              if (item.el.getAttribute('placeholder') !== tr) {
                item.el.setAttribute('placeholder', tr);
              }
              appliedPhMap.set(item.el, tr);
              knownTranslatedStrings.add(tr.trim());
            }
          }
        } finally {
          isMutatingInternally = false;
        }
      };

      applyCached();

      // Prioritize placeholders + visible viewport items first; cap offscreen at 80 per pass
      const orderedMissing = [
        ...Array.from(priorityMisses),
        ...Array.from(visibleMisses),
        ...Array.from(offscreenMisses).slice(0, 60),
      ];
      const uniqueMissing = Array.from(new Set(orderedMissing));
      if (uniqueMissing.length === 0) {
        if (activeRequests === 0) setIsTranslatingUI(false);
        return;
      }

      activeRequests++;
      setIsTranslatingUI(true);
      const chunks: string[][] = [];
      for (let i = 0; i < uniqueMissing.length; i += 55) {
        chunks.push(uniqueMissing.slice(i, i + 55));
      }

      uniqueMissing.forEach((m) => inFlightTexts.add(`${activeLang}::${m}`));
      let addedNew = false;
      try {
        for (const batch of chunks) {
          if (cancelled) break;
          try {
            const res = await fetch('/api/nora/translate-batch', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ items: batch, targetLanguage: activeLang }),
            });
            const data = await res.json();
            if (res.ok && data.usedAI === true && Array.isArray(data.translations)) {
              batch.forEach((origText, idx) => {
                const tr = data.translations[idx];
                if (typeof tr === 'string' && tr.trim()) {
                  setCachedTranslation(activeLang, origText, tr.trim());
                  addedNew = true;
                }
              });
            }
          } catch {}
          if (!cancelled && addedNew) {
            persistUiCache();
            applyCached();
          }
        }
      } finally {
        uniqueMissing.forEach((m) => inFlightTexts.delete(`${activeLang}::${m}`));
        activeRequests = Math.max(0, activeRequests - 1);
        if (!cancelled) {
          if (activeRequests === 0) setIsTranslatingUI(false);
          if (addedNew) scheduleScan();
        }
      }
    };

    const scheduleScan = () => {
      if (cancelled || isMutatingInternally) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        collectAndTranslate();
      }, 90);
    };

    if (activeLang === 'en') {
      restoreEnglish();
      const t1 = setTimeout(restoreEnglish, 60);
      const t2 = setTimeout(restoreEnglish, 250);
      setIsTranslatingUI(false);
      return () => {
        cancelled = true;
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }

    const initTimer = setTimeout(() => {
      collectAndTranslate();
    }, 40);

    const rootEl = getRoot();
    const observer = new MutationObserver(() => {
      if (!isMutatingInternally && activeLang !== 'en') {
        scheduleScan();
      }
    });

    if (rootEl) {
      observer.observe(rootEl, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    const onScroll = () => {
      if (!isMutatingInternally && activeLang !== 'en') {
        scheduleScan();
      }
    };
    window.addEventListener('scroll', onScroll, true);

    return () => {
      cancelled = true;
      clearTimeout(initTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      observer.disconnect();
      window.removeEventListener('scroll', onScroll, true);
      restoreEnglish();
    };
  }, [langConfig.code]);

  const setLang = useCallback((code: string) => {
    const valid = UI_LANGUAGES.find((l) => l.code === code)?.code || 'en';
    setLangState(valid);
    const tok = localStorage.getItem('token');
    if (tok) {
      fetch('/api/nora/user-language', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
        body: JSON.stringify({ language: valid }),
      }).catch(() => {});
    }
  }, []);

  const t = useCallback(
    (key: string, fallback?: string) => {
      const dict = DICTIONARIES[langConfig.code] || DICTIONARIES.en;
      return dict[key] || DICTIONARIES.en[key] || fallback || key;
    },
    [langConfig.code]
  );

  return (
    <I18nContext.Provider value={{ lang: langConfig.code, langConfig, setLang, t, isTranslatingUI }}>
      {children}
    </I18nContext.Provider>
  );
};

export const useI18n = () => useContext(I18nContext);
