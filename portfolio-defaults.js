(function (global) {
  const project = (id, title, categories, shortDescription, overview, status, technologies, details) => ({
    id,
    title,
    categories,
    shortDescription,
    overview,
    status,
    startDate: '',
    completionDate: '',
    technologies,
    details,
    links: { github: '', demo: '', documentation: '' },
    media: { thumbnailAssetId: null, screenshotAssetIds: [] }
  });

  global.PortfolioSeedProjects = [
    project(
      'fincell',
      'FinCell – Lost Device Tracker',
      ['mobile'],
      'A Flutter application prototype for device registration, Lost Mode, background tracking, and real-time location viewing.',
      'A Flutter-based lost device tracking application designed to help users monitor and locate their devices. Its implementation connects a Flutter interface to Firebase services and native Android functionality.',
      'Personal Project / Implemented Prototype',
      {
        languages: ['Dart', 'Kotlin'],
        frameworks: ['Flutter', 'flutter_map'],
        libraries: ['CameraX'],
        backend: ['Firebase Authentication', 'Firebase Storage'],
        databases: ['Cloud Firestore'],
        tools: ['OpenStreetMap']
      },
      {
        problemStatement: 'A user who has misplaced a device needs a way to identify it and view its reported location. FinCell brings device identification, Lost Mode, and location viewing together in one mobile application.',
        objective: 'Build a Flutter application with device-specific tracking information, background location handling on Android, and a Trace Page that displays location updates.',
        roleContributions: 'Generated unique device codes; integrated Firebase Authentication, Cloud Firestore, Firebase Storage, CameraX, OpenStreetMap, and flutter_map; implemented Lost Mode and the Trace Page.',
        majorFeatures: [
          'Unique device code generation.',
          'Firebase Authentication and Cloud Firestore integration.',
          'Firebase Storage integration.',
          'Background location tracking through a Kotlin LocationForegroundService.',
          'Android BootReceiver service restart handling.',
          'CameraX photo capture.',
          'Lost Mode and Trace Page with real-time location updates.',
          'Real-time Firestore listeners and Firestore security rules for device ownership validation.',
          'Permission management and battery-optimization handling.',
          'OpenStreetMap display with flutter_map.'
        ],
        systemArchitecture: 'Flutter communicates with native Android functionality through a MethodChannel. Kotlin LocationForegroundService handles background tracking, while Android BootReceiver supports service restart handling. Firebase maintains device-specific tracking information.',
        applicationWorkflow: 'Device-specific tracking information is maintained through Firebase. Background location tracking is handled by the Kotlin foreground service, and location updates are presented in the Trace Page through real-time Firestore listeners.',
        frontendImplementation: 'Flutter provides the mobile application interface, Lost Mode, and Trace Page. The map uses OpenStreetMap with flutter_map.',
        backendImplementation: 'Firebase Authentication, Firebase Storage, and Cloud Firestore are integrated into the application.',
        databaseDesign: 'Cloud Firestore stores device-specific tracking information and applies ownership validation through security rules.',
        apiIntegration: 'Flutter communicates with native Android functionality through a MethodChannel.',
        challengesFaced: 'Integrating Flutter with Android background location behavior and accounting for Android service lifecycle, permissions, and battery optimization.',
        solutionsImplemented: 'Used a Kotlin foreground service and BootReceiver, connected native functionality through a MethodChannel, and implemented permission and battery-optimization handling.',
        keyLearnings: 'Cross-platform and native Android integration, background service lifecycle handling, Firebase integration, and location display.',
        futureEnhancements: 'Remote device wiping and factory-reset detection are not implemented.'
      }
    ),
    project(
      'rewards',
      'Student-to-Student Reward Points Transfer',
      ['web', 'browser'],
      'A portal extension and backend demonstration using an independent ledger; it does not change official institutional points.',
      'A Chrome extension and FastAPI backend demonstration for student-to-student reward point transfers in the Saveetha Learner Portal interface. It uses an independent demonstration ledger.',
      'Working Prototype – Independent Demo Ledger',
      {
        languages: ['HTML', 'CSS', 'JavaScript', 'Python'],
        frameworks: ['Chrome Extension Manifest V3', 'FastAPI'],
        libraries: ['SQLAlchemy'],
        backend: ['FastAPI', 'JWT', 'Role-Based Access Control'],
        databases: ['PostgreSQL'],
        tools: ['Alembic', 'Bulk Excel student import']
      },
      {
        problemStatement: 'The project explores how a student-to-student points transfer interaction can be demonstrated in a portal interface without modifying the institution’s official reward points database.',
        objective: 'Build an extension-to-backend demonstration with authenticated roles and a separate ledger for recording sample point transfers.',
        roleContributions: 'Implemented the portal extension interface, FastAPI backend integration, database-backed demonstration ledger, authentication, role-based access, and student management workflows.',
        majorFeatures: [
          'Manifest V3 Chrome extension.',
          'Floating trigger button injected into the portal and modal-based transfer interface.',
          'Independent demo ledger.',
          'FastAPI backend and PostgreSQL integration.',
          'SQLAlchemy ORM and Alembic database migrations.',
          'JWT authentication and Role-Based Access Control.',
          'Admin student management and bulk Excel student import.',
          'Demo credit functionality.',
          'Double-entry ledger and transfer transaction recording.',
          'Backend health verification and extension-to-backend communication.'
        ],
        systemArchitecture: 'The Chrome extension adds a floating trigger and modal to the portal interface. It communicates with a FastAPI backend, which uses PostgreSQL and an independent demonstration ledger.',
        applicationWorkflow: 'The extension opens a transfer interface, communicates with the backend, and records demonstration transfers in the independent ledger.',
        frontendImplementation: 'HTML, CSS, and JavaScript power the Manifest V3 extension, including the injected floating button and modal transfer interface.',
        backendImplementation: 'FastAPI provides backend functionality with JWT authentication and Role-Based Access Control.',
        databaseDesign: 'PostgreSQL is integrated through SQLAlchemy. Alembic manages schema migrations, and the demonstration ledger uses double-entry transaction recording.',
        apiIntegration: 'The extension communicates with the FastAPI backend and includes backend health verification.',
        challengesFaced: 'Keeping the demonstration ledger independent from the institution’s official points data while connecting the extension and backend.',
        solutionsImplemented: 'Implemented a separate ledger and backend architecture for the demonstration; no official institutional points database is modified.',
        keyLearnings: 'Chrome extension integration, REST backend communication, database migrations, role-based access, and ledger transaction structure.',
        futureEnhancements: '',
        links: { github: '', demo: '', documentation: '' }
      }
    ),
    project(
      'slot-booker',
      'Saveetha Smart Slot Booker',
      ['browser'],
      'A browser extension prototype for monitoring event availability and running configured booking schedules with confirmation checks.',
      'A Chrome Extension Manifest V3 prototype that monitors event booking availability on the Saveetha Learner Portal and runs previously configured booking schedules.',
      'Working Prototype / Ongoing Development',
      {
        languages: ['JavaScript'],
        frameworks: ['Chrome Extension Manifest V3'],
        libraries: ['Chrome APIs', 'DOMParser', 'MutationObserver'],
        backend: [],
        databases: [],
        tools: ['HTML', 'CSS', 'chrome.storage.local', 'chrome.alarms', 'Asia/Kolkata timezone']
      },
      {
        problemStatement: 'This prototype monitors portal event information and manages previously configured booking schedules.',
        objective: 'Provide an extension-based workflow for detecting events, persisting schedules, monitoring availability, validating booking details, and checking for portal confirmation.',
        roleContributions: 'Implemented event detection and extraction, schedule management, availability monitoring, booking validation, confirmation checks, and error handling in a Manifest V3 extension.',
        majorFeatures: [
          'Automatic event detection and event information extraction.',
          'Scheduled booking management for up to four slots.',
          'Schedule persistence using chrome.storage.local.',
          'chrome.alarms scheduling, including a pre-opening monitoring alarm.',
          'Asia/Kolkata timezone handling.',
          'Same-origin authenticated page monitoring with fresh HTML retrieval.',
          'DOMParser-based event card synchronization and MutationObserver-based DOM monitoring.',
          'Booking window, event date, venue, session ID, and CSRF token validation.',
          'Capacity, availability, and purpose field validation.',
          'Booking confirmation detection.',
          'Network interruption and session expiry handling.'
        ],
        systemArchitecture: 'The Manifest V3 extension combines controlled same-origin GET requests, DOMParser synchronization, MutationObserver monitoring, chrome.storage.local, and chrome.alarms.',
        applicationWorkflow: 'The extension detects and extracts event information, persists configured schedules, monitors before a booking window, validates event and session details, and checks for portal confirmation.',
        frontendImplementation: 'JavaScript, HTML, and CSS provide the extension interface and page monitoring behavior.',
        backendImplementation: '',
        databaseDesign: 'Schedule data is persisted locally with chrome.storage.local.',
        apiIntegration: 'Monitoring uses fresh same-origin HTML retrieval within the authenticated browser session.',
        challengesFaced: 'Keeping event information synchronized with changing page content and handling session expiry or network interruption around scheduled execution.',
        solutionsImplemented: 'Combined controlled same-origin requests, DOMParser synchronization, MutationObserver monitoring, booking validation, and confirmation detection.',
        keyLearnings: 'Manifest V3 event scheduling, page synchronization, local schedule persistence, and confirmation-aware browser workflows.',
        futureEnhancements: ''
      }
    ),
    project(
      'codemind',
      'CodeMind AI',
      ['ai'],
      'An in-development developer tool exploring local language models, embeddings, and project knowledge retrieval.',
      'An AI-assisted developer tool exploring local language models, semantic embeddings, and project knowledge retrieval.',
      'In Development',
      {
        languages: ['Python'],
        frameworks: ['Ollama'],
        libraries: ['nomic-embed-text', 'Embeddings'],
        backend: ['Local LLM integration'],
        databases: ['PostgreSQL', 'pgvector', 'SQLite fallback exploration'],
        tools: ['Exported Figma templates', 'Local development configuration']
      },
      {
        problemStatement: 'CodeMind AI explores how local language models and semantic retrieval can help work with project knowledge.',
        objective: 'Develop an AI-assisted developer tool concept using local LLM integration, embedding generation, and a project knowledge retrieval architecture.',
        roleContributions: 'Worked on local LLM integration, embedding model exploration, PostgreSQL setup, pgvector exploration, project structure, and UI development.',
        majorFeatures: [
          'Local LLM integration using Ollama.',
          'Embedding model exploration with nomic-embed-text.',
          'PostgreSQL database setup and pgvector exploration.',
          'Project knowledge retrieval architecture exploration.',
          'Backend and frontend project structure.',
          'UI development using exported Figma templates.',
          'SQLite fallback exploration when Docker was unavailable.'
        ],
        systemArchitecture: 'The project has frontend and backend structure and explores local LLM, embedding, and project knowledge retrieval components. The project remains in development.',
        applicationWorkflow: 'Project knowledge retrieval is an area of ongoing development; a production-ready retrieval flow is not claimed.',
        frontendImplementation: 'UI development used exported Figma templates.',
        backendImplementation: 'Backend project structure and local LLM workflows are in development.',
        databaseDesign: 'PostgreSQL was set up and pgvector explored. SQLite fallback was explored when Docker was unavailable.',
        apiIntegration: '',
        challengesFaced: 'Local development and database configuration, including Docker unavailability.',
        solutionsImplemented: 'Explored SQLite as a fallback when Docker was unavailable.',
        keyLearnings: 'Local LLM integration, embedding models, vector database concepts, and local development configuration.',
        futureEnhancements: 'Continue development of project knowledge retrieval and remaining AI-assisted functionality.'
      }
    ),
    project(
      'threatshield',
      'ThreatShield',
      ['research'],
      'A research-oriented concept exploring collaborative threat intelligence sharing and privacy-preserving learning techniques.',
      'A research-oriented project concept focused on collaborative threat intelligence sharing while exploring privacy-preserving learning techniques.',
      'Research Concept / Design Exploration',
      {
        languages: [],
        frameworks: ['Federated Learning', 'Flower'],
        libraries: ['STIX 2.1'],
        backend: [],
        databases: ['Permissioned Ledger concepts'],
        tools: ['Differential Privacy', 'Secure Aggregation', 'Trust-Aware Validation']
      },
      {
        problemStatement: 'The concept explores collaborative threat intelligence sharing alongside privacy-preserving approaches to learning and validation.',
        objective: 'Explore a proposed architecture that combines threat intelligence representation, federated learning, privacy techniques, trust-aware validation, and permissioned ledger concepts.',
        roleContributions: 'Research and design exploration of the listed threat intelligence and privacy-preserving learning components.',
        majorFeatures: [
          'STIX 2.1 threat intelligence representation.',
          'Federated Learning architecture exploration with Flower.',
          'Differential Privacy.',
          'Secure Aggregation.',
          'Trust-Aware Validation.',
          'Permissioned Ledger concepts.'
        ],
        systemArchitecture: 'The proposed architecture explores STIX 2.1, Federated Learning with Flower, Differential Privacy, Secure Aggregation, Trust-Aware Validation, and Permissioned Ledger concepts.',
        applicationWorkflow: 'A collaborative threat intelligence sharing workflow is a proposed research concept, not a completed software system.',
        frontendImplementation: '',
        backendImplementation: '',
        databaseDesign: 'Permissioned Ledger concepts are part of the design exploration; a completed ledger implementation is not claimed.',
        apiIntegration: '',
        challengesFaced: '',
        solutionsImplemented: '',
        keyLearnings: 'Research into privacy-preserving learning and collaborative threat intelligence architecture.',
        futureEnhancements: 'Further design and implementation exploration; the listed components are not represented as a completed product.'
      }
    ),
    project(
      'market-price',
      'Market Price Prediction',
      ['ai'],
      'A project exploring historical market data analysis and predictive modelling; specific dataset and results are not listed.',
      'An academic / personal Machine Learning project focused on exploring historical market data and predictive modelling.',
      'Academic / Personal Project',
      {
        languages: ['Python'],
        frameworks: ['Machine Learning'],
        libraries: [],
        backend: [],
        databases: [],
        tools: ['Data Analysis']
      },
      {
        problemStatement: '',
        objective: 'Explore historical market data and predictive modelling techniques.',
        roleContributions: '',
        majorFeatures: [],
        systemArchitecture: '',
        applicationWorkflow: '',
        frontendImplementation: '',
        backendImplementation: '',
        databaseDesign: '',
        apiIntegration: '',
        challengesFaced: '',
        solutionsImplemented: '',
        keyLearnings: '',
        futureEnhancements: ''
      }
    )
  ];

  global.PortfolioSeedProjects.forEach((entry, index) => {
    if (typeof entry.published !== 'boolean') entry.published = entry.id !== 'threatshield';
    if (typeof entry.featured !== 'boolean') entry.featured = false;
    if (!Number.isFinite(entry.displayOrder)) entry.displayOrder = index;
    if (!entry.createdAt) entry.createdAt = '';
    if (!entry.updatedAt) entry.updatedAt = '';
  });

  global.PortfolioDefaultSettings = {
    name: 'Koppala Naveen',
    heroKicker: "Hello, I'm",
    heroEyebrow: 'SOFTWARE · MOBILE · AI',
    profileCaption: 'SOFTWARE · MOBILE · LEARNING',
    professionalTitle: 'Software Developer · Flutter Developer · Python Programmer',
    heroIntroduction: 'I build software with a focus on Flutter application development, Python programming, backend development, and database integration. I’m also exploring AI and Machine Learning projects and browser extension development.',
    heroProjectsLabel: 'Explore projects',
    heroProjectsHref: '#projects',
    heroContactLabel: 'Contact',
    heroContactHref: '#contact',
    heroResumeLabel: 'Resume',
    heroPhotoSizeDesktop: 176,
    heroPhotoSizeMobile: 138,
    contactPhotoWidthDesktop: 200,
    contactPhotoHeightDesktop: 200,
    contactPhotoWidthMobile: 168,
    contactPhotoHeightMobile: 168,
    contactPhotoPosXDesktop: 50,
    contactPhotoPosYDesktop: 50,
    contactPhotoPosXMobile: 50,
    contactPhotoPosYMobile: 50,
    contactCardOrder: ['image', 'name', 'designation', 'social'],
    contactNameAlign: 'left',
    contactDesignationAlign: 'left',
    contactSocialAlign: 'left',
    aboutHeadingPrimary: 'Curious mind.',
    aboutHeadingAccent: 'Practical builder.',
    aboutLead: 'I’m a Computer Science student with a strong interest in building useful, well-considered software.',
    aboutParagraphs: [
      'My project work spans Flutter applications, Python programming, backend integration, browser extensions, and database-connected systems. I enjoy turning ideas into practical software and improving my engineering skills through implementation.',
      'I’m continuing to develop my Flutter and software engineering skills while exploring local language models, embeddings, and practical Machine Learning projects.'
    ],
    aboutTags: ['Flutter development', 'Python', 'Backend & databases', 'Browser extensions', 'AI & Machine Learning'],
    skillsHeadingPrimary: 'Technologies I',
    skillsHeadingAccent: 'work with.',
    skillsSubtitle: 'A practical toolkit built through coursework, learning, and project development.',
    skills: [
      { category: 'Programming', items: ['Python', 'Dart', 'Java'] },
      { category: 'Mobile Development', items: ['Flutter', 'Android Development'] },
      { category: 'Web Development', items: ['HTML', 'CSS', 'JavaScript'] },
      { category: 'Backend', items: ['FastAPI', 'Flask', 'REST APIs'] },
      { category: 'Database', items: ['PostgreSQL', 'Firebase', 'Cloud Firestore', 'SQLite'] },
      { category: 'AI & Machine Learning', items: ['Ollama', 'Scikit-learn', 'Embeddings', 'Machine Learning'] }
    ],
    servicesHeadingPrimary: 'Ideas into',
    servicesHeadingAccent: 'useful software.',
    servicesSubtitle: 'Areas grounded in my existing skills and project work. We can discuss the scope and fit for your idea.',
    servicesCtaLabel: 'Discuss a project',
    servicesCtaHref: '#contact',
    services: [
      {
        id: 'service-flutter-mobile-prototypes',
        title: 'Flutter mobile prototypes',
        description: 'Mobile app interfaces and prototypes, including Flutter-to-Android integrations and database-connected features.',
        supportingDetails: 'Flutter · Dart · Android · Firebase',
        displayOrder: 0,
        published: true
      },
      {
        id: 'service-web-interfaces-extensions',
        title: 'Web interfaces & extensions',
        description: 'Responsive web interfaces and browser extension prototypes that connect page interactions to application workflows.',
        supportingDetails: 'HTML · CSS · JavaScript · Chrome Extensions',
        displayOrder: 1,
        published: true
      },
      {
        id: 'service-python-backend-prototypes',
        title: 'Python & backend prototypes',
        description: 'Python backend and database-connected prototypes, including REST API workflows and data management.',
        supportingDetails: 'Python · FastAPI · Flask · PostgreSQL',
        displayOrder: 2,
        published: true
      },
      {
        id: 'service-ai-ml-exploration',
        title: 'AI & Machine Learning exploration',
        description: 'Early-stage prototypes and exploration involving Python, local language models, embeddings, and predictive modelling.',
        supportingDetails: 'Python · Ollama · Embeddings · Scikit-learn',
        displayOrder: 3,
        published: true
      }
    ],
    learningHeadingPrimary: 'Progress through',
    learningHeadingAccent: 'practice.',
    learningSubtitle: 'A record of topics, exercises, and lessons from ongoing technical practice.',
    experienceHeadingPrimary: 'Learning through',
    experienceHeadingAccent: 'practice.',
    experienceSubtitle: 'Early industry exposure in Machine Learning.',
    experience: [
      {
        id: 'experience-machine-learning-internship-2025',
        role: 'Machine Learning Internship',
        organization: 'Retech Solutions Pvt. Ltd.',
        date: 'JANUARY 2025',
        description: 'Practical exposure to Python-based Machine Learning concepts and ML pipeline development.',
        displayOrder: 0,
        published: true
      }
    ],
    educationHeadingPrimary: 'A foundation for',
    educationHeadingAccent: 'what’s next.',
    education: [
      {
        id: 'education-undergraduate',
        qualification: 'B.E. – Computer Science and Engineering',
        institution: '',
        date: 'UNDERGRADUATE',
        description: '',
        displayOrder: 0,
        published: true
      },
      {
        id: 'education-higher-secondary',
        qualification: '',
        institution: 'Dr. B.S.R College',
        date: 'HIGHER SECONDARY',
        description: '',
        displayOrder: 1,
        published: true
      },
      {
        id: 'education-secondary',
        qualification: '',
        institution: 'Viswam Higher Secondary School',
        date: 'SECONDARY',
        description: '',
        displayOrder: 2,
        published: true
      }
    ],
    contactHeading: 'Have an opportunity\nor an idea?',
    contactCopy: 'I’m interested in connecting with people working on software, mobile applications, backend systems, and AI. Reach out and let’s talk.',
    publicContactLabel: 'Public contact link',
    footerCopyrightTemplate: '© {year} {name}',
    footerBackToTopLabel: 'Back to top ↑',
    footerBackToTopLabel: 'Back to top ↑',
    footerLinks: [
      { id: 'footer-about', label: 'About', href: '#about', displayOrder: 0, published: true },
      { id: 'footer-projects', label: 'Projects', href: '#projects', displayOrder: 1, published: true },
      { id: 'footer-contact', label: 'Contact', href: '#contact', displayOrder: 2, published: true }
    ],
    socialLinks: { github: '', linkedin: '' },
    extraSocialLinks: [],
    contactDetails: { publicUrl: '' }
  };
})(window);
