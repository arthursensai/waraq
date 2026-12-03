import type { Category, Lang } from "./config";

type Dict = {
  siteName: string;
  tagline: string;
  nav: { home: string; about: string; app: string; feed: string };
  skip: string;
  heroEyebrow: string;
  heroTitle: string;
  heroText: string;
  featured: string;
  latest: string;
  allArticles: string;
  readMore: string;
  minRead: (n: number) => string;
  published: string;
  updated: string;
  by: string;
  toc: string;
  related: string;
  breadcrumbHome: string;
  noPosts: string;
  noPostsInCategory: string;
  translationMissing: string;
  readInOtherLanguage: (label: string) => string;
  availableIn: string;
  language: string;
  categories: Record<Category, { name: string; description: string }>;
  authorIntroTitle: string;
  authorIntro: string;
  authorCta: string;
  newsletterTitle: string;
  newsletterText: string;
  ctaTitle: string;
  ctaText: string;
  ctaButton: string;
  footerNote: string;
  about: {
    title: string;
    description: string;
    heading: string;
    paragraphs: string[];
    interestsTitle: string;
    interests: string[];
    projectTitle: string;
    projectText: string;
    linksTitle: string;
    articlesTitle: string;
    github: string;
    linkedin: string;
    portfolio: string;
    visitWaraq: string;
    role: string;
  };
  notFoundTitle: string;
  notFoundText: string;
};

export const dictionaries: Record<Lang, Dict> = {
  en: {
    siteName: "Waraq Journal",
    tagline:
      "Exploring the art of reading, organizing knowledge, and building meaningful digital experiences.",
    nav: { home: "Journal", about: "About", app: "Open Waraq", feed: "RSS" },
    skip: "Skip to content",
    heroEyebrow: "An independent publication",
    heroTitle: "Reading, knowledge, and the craft of building for readers.",
    heroText:
      "Essays on reading habits and personal libraries, alongside an engineering journal about building Waraq.",
    featured: "Featured",
    latest: "Latest articles",
    allArticles: "All articles",
    readMore: "Read article",
    minRead: (n) => `${n} min read`,
    published: "Published",
    updated: "Updated",
    by: "By",
    toc: "On this page",
    related: "Keep reading",
    breadcrumbHome: "Journal",
    noPosts: "Articles are on their way. Check back soon.",
    noPostsInCategory: "No articles in this category yet.",
    translationMissing:
      "This article is not available in your language yet.",
    readInOtherLanguage: (label) => `Read in ${label}`,
    availableIn: "Also available in",
    language: "Language",
    categories: {
      "reading-culture": {
        name: "Reading & Culture",
        description:
          "Reading habits, books, literature, and learning through what we read.",
      },
      "digital-libraries": {
        name: "Digital Libraries",
        description:
          "Building, organizing, and getting more from a personal digital library.",
      },
      "engineering-journal": {
        name: "Engineering Journal",
        description:
          "Decisions, trade-offs, and lessons from building Waraq.",
      },
    },
    authorIntroTitle: "About the author",
    authorIntro:
      "I'm Mohammed, a self-taught full-stack developer and the creator of Waraq. I write here about reading and about the engineering decisions behind the product.",
    authorCta: "More about me",
    newsletterTitle: "Follow along",
    newsletterText:
      "A newsletter is not set up yet. For now, the RSS feed is the best way to follow new articles.",
    ctaTitle: "Keep your reading in one place",
    ctaText:
      "Waraq is a personal reading library: upload your PDFs, read in the browser, and keep notes with each document.",
    ctaButton: "Try Waraq",
    footerNote: "Written and built by Mohammed Ait Sidi Bah.",
    about: {
      title: "About Mohammed Ait Sidi Bah",
      description:
        "Self-taught full-stack developer from Fès, Morocco, and the creator of Waraq, a personal reading library.",
      heading: "Hi, I'm Mohammed (Arthur online).",
      paragraphs: [
        "I'm a self-taught full-stack developer based in Fès, Morocco. I build practical web products with Next.js, TypeScript, and Supabase.",
        "Waraq is my main project: a personal reading library where you can store documents, read them in the browser, and keep notes tied to what you read. This journal is where I document the ideas and engineering decisions behind it.",
        "I'm aiming for a Fachinformatiker für Anwendungsentwicklung Ausbildung in Germany, and I'm using this publication to practise technical writing and show how I think about software.",
      ],
      interestsTitle: "Technical interests",
      interests: [
        "Software architecture and maintainable code",
        "Database design with PostgreSQL",
        "Authentication and access control",
        "Testing and reliability",
        "Reading experiences on the web",
      ],
      projectTitle: "Waraq",
      projectText:
        "A document tracking and reading web app built with Next.js, TypeScript, Supabase, and PostgreSQL. It is live at waraq.tech and the source is on GitHub.",
      linksTitle: "Elsewhere",
      articlesTitle: "Engineering articles",
      github: "GitHub",
      linkedin: "LinkedIn",
      portfolio: "Portfolio",
      visitWaraq: "Visit Waraq",
      role: "Full-stack developer · Creator of Waraq",
    },
    notFoundTitle: "Article not found",
    notFoundText: "The page you are looking for does not exist.",
  },
  ar: {
    siteName: "مجلة ورق",
    tagline:
      "استكشاف فنّ القراءة وتنظيم المعرفة وبناء تجارب رقمية ذات معنى.",
    nav: { home: "المجلة", about: "عن الكاتب", app: "افتح ورق", feed: "RSS" },
    skip: "انتقل إلى المحتوى",
    heroEyebrow: "منشور مستقل",
    heroTitle: "القراءة والمعرفة وصنعة البناء للقرّاء.",
    heroText:
      "مقالات عن عادات القراءة والمكتبات الشخصية، إلى جانب يوميات هندسية عن بناء ورق.",
    featured: "مقال مميّز",
    latest: "أحدث المقالات",
    allArticles: "كل المقالات",
    readMore: "اقرأ المقال",
    minRead: (n) =>
      n === 1
        ? "دقيقة واحدة للقراءة"
        : n === 2
          ? "دقيقتان للقراءة"
          : n <= 10
            ? `${n} دقائق للقراءة`
            : `${n} دقيقة للقراءة`,
    published: "نُشر",
    updated: "حُدِّث",
    by: "بقلم",
    toc: "في هذه الصفحة",
    related: "تابع القراءة",
    breadcrumbHome: "المجلة",
    noPosts: "المقالات قادمة قريبًا.",
    noPostsInCategory: "لا توجد مقالات في هذا التصنيف بعد.",
    translationMissing: "هذا المقال غير متوفر بلغتك بعد.",
    readInOtherLanguage: (label) => `اقرأ بـ${label}`,
    availableIn: "متوفر أيضًا بـ",
    language: "اللغة",
    categories: {
      "reading-culture": {
        name: "القراءة والثقافة",
        description:
          "عادات القراءة والكتب والأدب والتعلّم مما نقرأ.",
      },
      "digital-libraries": {
        name: "المكتبات الرقمية",
        description: "بناء المكتبة الرقمية الشخصية وتنظيمها والاستفادة منها.",
      },
      "engineering-journal": {
        name: "يوميات هندسية",
        description: "قرارات ومفاضلات ودروس من بناء ورق.",
      },
    },
    authorIntroTitle: "عن الكاتب",
    authorIntro:
      "أنا محمد، مطوّر ويب متكامل (Full-stack) تعلّمت ذاتيًا، ومؤسس ورق. أكتب هنا عن القراءة وعن القرارات الهندسية وراء المنتج.",
    authorCta: "المزيد عني",
    newsletterTitle: "تابعني",
    newsletterText:
      "لم تُفعَّل النشرة البريدية بعد. حاليًا أفضل طريقة لمتابعة المقالات الجديدة هي خلاصة RSS.",
    ctaTitle: "اجمع قراءاتك في مكان واحد",
    ctaText:
      "ورق مكتبة قراءة شخصية: ارفع ملفات PDF، واقرأ داخل المتصفح، ودوّن ملاحظاتك مع كل مستند.",
    ctaButton: "جرّب ورق",
    footerNote: "كتابة وبناء محمد آيت سيدي باه.",
    about: {
      title: "عن محمد آيت سيدي باه",
      description:
        "مطوّر ويب متكامل تعلّم ذاتيًا من فاس بالمغرب، ومؤسس ورق، مكتبة قراءة شخصية.",
      heading: "مرحبًا، أنا محمد (آرثر على الإنترنت).",
      paragraphs: [
        "أنا مطوّر ويب متكامل تعلّمت ذاتيًا، أعيش في فاس بالمغرب. أبني منتجات ويب عملية باستخدام Next.js وTypeScript وSupabase.",
        "ورق هو مشروعي الرئيسي: مكتبة قراءة شخصية تحفظ فيها مستنداتك وتقرؤها داخل المتصفح وتدوّن ملاحظات مرتبطة بما تقرأ. وهذه المجلة هي المكان الذي أوثّق فيه الأفكار والقرارات الهندسية وراءه.",
        "أطمح إلى التدريب المهني Fachinformatiker für Anwendungsentwicklung في ألمانيا، وأستخدم هذا المنشور لأتمرّن على الكتابة التقنية وأُظهر طريقة تفكيري في البرمجيات.",
      ],
      interestsTitle: "اهتمامات تقنية",
      interests: [
        "هندسة البرمجيات والشيفرة القابلة للصيانة",
        "تصميم قواعد البيانات باستخدام PostgreSQL",
        "المصادقة وإدارة الصلاحيات",
        "الاختبارات والموثوقية",
        "تجارب القراءة على الويب",
      ],
      projectTitle: "ورق",
      projectText:
        "تطبيق ويب لتتبع المستندات وقراءتها، مبني بـ Next.js وTypeScript وSupabase وPostgreSQL. متاح على waraq.tech والشيفرة المصدرية على GitHub.",
      linksTitle: "في أماكن أخرى",
      articlesTitle: "مقالات هندسية",
      github: "GitHub",
      linkedin: "LinkedIn",
      portfolio: "الموقع الشخصي",
      visitWaraq: "زيارة ورق",
      role: "مطوّر ويب متكامل · مؤسس ورق",
    },
    notFoundTitle: "المقال غير موجود",
    notFoundText: "الصفحة التي تبحث عنها غير موجودة.",
  },
};

export const t = (lang: Lang) => dictionaries[lang];
