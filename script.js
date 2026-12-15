const menuToggle = document.getElementById('menuToggle');
const navLinks = document.getElementById('navLinks');
const siteHeader = document.querySelector('.site-header');
const scrollProgress = document.getElementById('scrollProgress');

function closeNavigation(restoreFocus) {
  navLinks.classList.remove('open');
  menuToggle.setAttribute('aria-expanded', 'false');
  menuToggle.setAttribute('aria-label', 'Open navigation');
  if (restoreFocus) menuToggle.focus();
}

menuToggle.addEventListener('click', () => {
  const isOpen = navLinks.classList.toggle('open');
  menuToggle.setAttribute('aria-expanded', String(isOpen));
  menuToggle.setAttribute('aria-label', isOpen ? 'Close navigation' : 'Open navigation');
});

navLinks.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => closeNavigation(false)));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && navLinks.classList.contains('open')) closeNavigation(true);
});
document.addEventListener('click', (event) => {
  if (navLinks.classList.contains('open') && !siteHeader.contains(event.target)) closeNavigation(false);
});
window.addEventListener('resize', () => {
  if (window.innerWidth > 1050 && navLinks.classList.contains('open')) closeNavigation(false);
});

const sectionLinks = document.querySelectorAll('.nav-links a[href^="#"]');
if ('IntersectionObserver' in window) {
  const sectionObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      sectionLinks.forEach((link) => {
        if (link.getAttribute('href') === `#${entry.target.id}`) {
          link.setAttribute('aria-current', 'location');
        } else {
          link.removeAttribute('aria-current');
        }
      });
    });
  }, { rootMargin: '-25% 0px -65% 0px' });
  document.querySelectorAll('main section[id]').forEach((section) => sectionObserver.observe(section));
  if ('MutationObserver' in window) {
    const updateObservedSections = (node, observe) => {
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const sections = [
        ...(node.matches('section[id]') ? [node] : []),
        ...node.querySelectorAll('section[id]')
      ];
      sections.forEach((section) => {
        if (observe) sectionObserver.observe(section);
        else sectionObserver.unobserve(section);
      });
    };
    const sectionMutationObserver = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.removedNodes.forEach((node) => updateObservedSections(node, false));
        mutation.addedNodes.forEach((node) => updateObservedSections(node, true));
      });
    });
    const main = document.querySelector('main');
    if (main) sectionMutationObserver.observe(main, { childList: true, subtree: true });
  }
}

const backToTop = document.getElementById('backToTop');
const footerBackToTop = document.getElementById('footerBackToTop');
let scrollFrameRequested = false;

function syncScrollChrome() {
  scrollFrameRequested = false;
  const scrollY = window.scrollY || window.pageYOffset || 0;
  if (siteHeader) siteHeader.classList.toggle('is-scrolled', scrollY > 18);
  if (backToTop) backToTop.classList.toggle('is-visible', scrollY > 500);
  if (scrollProgress) {
    const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
    const progress = scrollableHeight > 0 ? Math.min(1, Math.max(0, scrollY / scrollableHeight)) : 0;
    scrollProgress.style.transform = `scaleX(${progress})`;
  }
}

function onScrollChrome() {
  if (scrollFrameRequested) return;
  scrollFrameRequested = true;
  window.requestAnimationFrame(syncScrollChrome);
}

window.addEventListener('scroll', onScrollChrome, { passive: true });
window.addEventListener('resize', onScrollChrome, { passive: true });
syncScrollChrome();

const scrollTopSmooth = (event) => {
  if (event) event.preventDefault();
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
};
if (backToTop) backToTop.addEventListener('click', () => scrollTopSmooth());
if (footerBackToTop) footerBackToTop.addEventListener('click', scrollTopSmooth);

// Keep the configured EmailJS identifiers intact; reply_to remains the visitor's email.
const EMAILJS_PUBLIC_KEY = 'kW-Soc2uIwfSJTpWM';
const EMAILJS_SERVICE_ID = 'service_b1oy95a';
const EMAILJS_TEMPLATE_ID = 'template_gpe0cyf';
const EMAILJS_SDK_URL = 'https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js';
let emailjsLoadPromise = null;
let emailjsInitialized = false;

function ensureEmailJsReady() {
  if (window.emailjs) {
    if (!emailjsInitialized) {
      window.emailjs.init({ publicKey: EMAILJS_PUBLIC_KEY });
      emailjsInitialized = true;
    }
    return Promise.resolve(window.emailjs);
  }
  if (emailjsLoadPromise) return emailjsLoadPromise;
  emailjsLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = EMAILJS_SDK_URL;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onload = () => {
      if (window.emailjs && !emailjsInitialized) {
        window.emailjs.init({ publicKey: EMAILJS_PUBLIC_KEY });
        emailjsInitialized = true;
      }
      if (window.emailjs) resolve(window.emailjs);
      else reject(new Error('EmailJS SDK unavailable after loading.'));
    };
    script.onerror = () => {
      emailjsLoadPromise = null;
      reject(new Error('Could not load EmailJS SDK.'));
    };
    document.head.append(script);
  });
  return emailjsLoadPromise;
}

if (window.emailjs) {
  window.emailjs.init({ publicKey: EMAILJS_PUBLIC_KEY });
  emailjsInitialized = true;
}

const contactForm = document.getElementById('contactForm');
const contactSubmit = document.getElementById('contactSubmit');
const formStatus = document.getElementById('formStatus');
const formFields = contactForm.querySelectorAll('input, textarea');
let isSubmitting = false;

contactForm.addEventListener('focusin', () => {
  ensureEmailJsReady().catch(() => null);
}, { once: true });

if ('IntersectionObserver' in window) {
  const contactSectionEl = document.getElementById('contact');
  if (contactSectionEl) {
    const contactSdkObserver = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        contactSdkObserver.disconnect();
        ensureEmailJsReady().catch(() => null);
      }
    }, { rootMargin: '250px 0px' });
    contactSdkObserver.observe(contactSectionEl);
  }
}

formFields.forEach((field) => {
  field.addEventListener('input', () => field.setCustomValidity(''));
});

contactForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (isSubmitting) return;

  formStatus.textContent = '';
  formStatus.classList.remove('error');
  formFields.forEach((field) => field.setCustomValidity(field.value.trim() ? '' : 'Please complete this field.'));
  if (!contactForm.reportValidity()) return;

  const configReady = [EMAILJS_PUBLIC_KEY, EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID]
    .every((value) => value && !value.startsWith('YOUR_'));
  if (!configReady) {
    formStatus.textContent = 'The contact service is temporarily unavailable. Please try again later.';
    formStatus.classList.add('error');
    return;
  }

  isSubmitting = true;
  contactSubmit.disabled = true;
  contactSubmit.setAttribute('aria-busy', 'true');
  contactSubmit.textContent = 'Sending…';

  const formData = new FormData(contactForm);
  const templateParams = {
    from_name: formData.get('from_name').trim(),
    from_email: formData.get('from_email').trim(),
    subject: formData.get('subject').trim(),
    message: formData.get('message').trim(),
    reply_to: formData.get('from_email').trim()
  };

  try {
    const emailjsClient = await ensureEmailJsReady();
    await emailjsClient.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, templateParams);
    formStatus.textContent = 'Message sent successfully. Thank you for reaching out!';
    contactForm.reset();
  } catch (error) {
    console.error('EmailJS delivery failed:', error);
    formStatus.textContent = 'Message could not be sent. Please try again later.';
    formStatus.classList.add('error');
  } finally {
    isSubmitting = false;
    contactSubmit.disabled = false;
    contactSubmit.removeAttribute('aria-busy');
    contactSubmit.innerHTML = 'Send message <span aria-hidden="true">↗</span>';
  }
});

window.PortfolioUI = Object.freeze({
  setProjects: (projects) => window.dispatchEvent(new CustomEvent('portfolio:projects-updated', { detail: projects })),
  openProjectDetails: (projectId) => window.dispatchEvent(new CustomEvent('portfolio:open-project', { detail: projectId }))
});
