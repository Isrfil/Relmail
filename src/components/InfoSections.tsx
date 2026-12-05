import type { Language } from '../types/mail';

interface InfoSectionsProps {
  lang: Language;
}

export function InfoSections({ lang }: InfoSectionsProps) {
  const features = [
    {
      titleEn: 'Instant Disposable Inbox',
      titleBn: 'তাৎক্ষণিক অস্থায়ী ইনবক্স',
      descEn:
        'Generate a working temporary email address in one click with zero registration or password setup.',
      descBn:
        'কোনো রেজিস্ট্রেশন বা পাসওয়ার্ড ছাড়াই এক ক্লিকে নতুন ইমেইল ঠিকানা তৈরি করুন।',
    },
    {
      titleEn: 'Automatic OTP Detection',
      titleBn: 'স্বয়ংক্রিয় OTP শনাক্তকরণ',
      descEn:
        'Verification codes inside incoming emails are highlighted automatically for single-click copying.',
      descBn:
        'ইনকামিং ইমেইলের ভেরিফিকেশন কোড বা OTP স্বয়ংক্রিয়ভাবে শনাক্ত করে এক ক্লিকে কপি করা যায়।',
    },
    {
      titleEn: 'Multiple Free Mail Providers',
      titleBn: 'একাধিক ফ্রি মেইল সার্ভার',
      descEn:
        'Switch seamlessly between Mail.tm, Guerrilla Mail, Maildrop, or your own custom domain.',
      descBn:
        'প্রয়োজন অনুযায়ী Mail.tm, Guerrilla Mail, বা Maildrop সার্ভারের মধ্যে সহজেই পরিবর্তন করুন।',
    },
    {
      titleEn: 'Sandboxed Safe Viewing',
      titleBn: 'নিরাপদ HTML প্রিভিউ',
      descEn:
        'Incoming HTML messages are stripped of scripts and rendered inside a strict browser sandbox.',
      descBn:
        'ইনবক্সে আসা HTML ইমেইল থেকে স্ক্রিপ্ট সরিয়ে নিরাপদ স্যান্ডবক্স ফ্রেমে দেখানো হয়।',
    },
  ];

  const faqs = [
    {
      qEn: 'What is a temporary email address?',
      qBn: 'টেম্পোরারি ইমেইল কী?',
      aEn: 'A temporary email is a short-lived inbox you can use to register on websites, test apps, or receive one-time verification links without exposing your personal email address to spam.',
      aBn: 'টেম্পোরারি ইমেইল হলো একটি স্বল্পমেয়াদী ইনবক্স যা দিয়ে আপনি নিজের আসল ইমেইল গোপন রেখে বিভিন্ন সাইটে সাইন-আপ ও OTP ভেরিফিকেশন করতে পারেন।',
    },
    {
      qEn: 'How long do messages stay in my inbox?',
      qBn: 'ইনবক্সে ইমেইল কতক্ষণ থাকে?',
      aEn: 'Retention depends on the selected mail provider—typically between 1 hour and 24 hours. You can also delete individual messages manually at any time.',
      aBn: 'সিলেক্ট করা প্রোভাইডারের ওপর নির্ভর করে ইমেইল সাধারণত ১ থেকে ২৪ ঘণ্টা পর্যন্ত থাকে। চাইলে যেকোনো সময় ডিলিটও করতে পারবেন।',
    },
    {
      qEn: 'Can I choose my own custom email name?',
      qBn: 'আমি কি নিজের পছন্দের নামে ইমেইল বানাতে পারব?',
      aEn: 'Yes. Click Custom Alias above the address bar to enter your preferred prefix and select an available domain.',
      aBn: 'হ্যাঁ, উপরের Custom Alias বাটনে ক্লিক করে নিজের পছন্দের নাম ও ডোমেইন দিয়ে ঠিকানা তৈরি করতে পারবেন।',
    },
  ];

  return (
    <div className="space-y-8 pt-4">
      {/* Features */}
      <section id="features" className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8">
        <div className="max-w-2xl mb-6">
          <h2 className="text-xl font-bold text-slate-900">
            {lang === 'bn' ? 'কেন RelayMail ব্যবহার করবেন' : 'Why Use RelayMail'}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            {lang === 'bn'
              ? 'আপনার মূল ইনবক্সকে স্প্যাম ও অনাকাঙ্ক্ষিত নিউজলেটার থেকে সুরক্ষিত রাখুন।'
              : 'Keep your personal inbox clean from spam, data brokers, and unwanted marketing emails.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {features.map((item, idx) => (
            <div key={idx} className="space-y-1.5">
              <h3 className="text-sm font-semibold text-slate-900">
                0{idx + 1}. {lang === 'bn' ? item.titleBn : item.titleEn}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {lang === 'bn' ? item.descBn : item.descEn}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8">
        <h2 className="text-xl font-bold text-slate-900 mb-5">
          {lang === 'bn' ? 'সাধারণ জিজ্ঞাসা (FAQ)' : 'Frequently Asked Questions'}
        </h2>
        <div className="divide-y divide-slate-200">
          {faqs.map((faq, idx) => (
            <div key={idx} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
              <h3 className="text-sm font-semibold text-slate-900">
                {lang === 'bn' ? faq.qBn : faq.qEn}
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
                {lang === 'bn' ? faq.aBn : faq.aEn}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Privacy Notice */}
      <section id="privacy" className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8">
        <h2 className="text-xl font-bold text-slate-900 mb-2">
          {lang === 'bn' ? 'প্রাইভেসি ও ব্যবহারবিধি' : 'Privacy & Acceptable Use'}
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
          {lang === 'bn'
            ? 'RelayMail শুধুমাত্র অস্থায়ী ভেরিফিকেশন ও সফটওয়্যার টেস্টিংয়ের জন্য তৈরি। এখানে কোনো ব্যক্তিগত অ্যাকাউন্ট বা ব্যাংকিং কাজে ডিসপোজেবল ঠিকানা ব্যবহার করা উচিত নয়, কারণ ঠিকানাগুলো মেয়াদ শেষে স্বয়ংক্রিয়ভাবে মুছে যায়।'
            : 'RelayMail provides disposable email addresses for privacy protection, sign-up verification, and software QA testing. Never use temporary mailboxes for banking, recovery emails, or sensitive personal accounts, as addresses and messages expire automatically.'}
        </p>
      </section>
    </div>
  );
}
