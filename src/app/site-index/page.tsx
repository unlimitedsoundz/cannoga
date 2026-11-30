import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { DliBanner } from '@/components/layout/DliBanner';
import { createStaticClient } from '@/lib/supabase/static';

export const revalidate = 3600;

export const metadata: Metadata = {
    title: 'Complete Master Site Directory',
    description: 'The complete directory indexing all academic schools, departments, degree programs, news, events, student guides, portals, and administrative policies across Cannoga College.',
    alternates: {
        canonical: 'https://cannogacollege.ca/site-index/',
    },
};

const masterDirectory = [
    {
        id: 'admissions',
        title: 'Admissions & Prospective Students',
        description: 'Programs of study, entrance requirements, tuition fees, and online application channels.',
        links: [
            { name: 'Admissions Landing Hub', href: '/admissions/' },
            { name: 'Academic Programs & Studies Directory', href: '/studies/' },
            { name: 'Degree Programmes Overview', href: '/degree-programmes/' },
            { name: 'Digital Viewbook', href: '/viewbook/' },
            { name: 'Diploma Admissions', href: '/admissions/bachelor/' },
            { name: 'Advanced Diploma Admissions', href: '/admissions/master/' },
            { name: 'Application Process & Timelines', href: '/admissions/application-process/' },
            { name: 'Country Entry Requirements', href: '/admissions/requirements/' },
            { name: 'Tuition Fees & Scholarships', href: '/admissions/tuition/' },
            { name: 'Admissions Contact Desk', href: '/admissions/contact-information/' },
            { name: 'Online Application Portal', href: '/portal/apply/' },
        ],
    },
    {
        id: 'student-guide',
        title: 'Student Guide & Onboarding',
        description: 'Essential guides for international, exchange, and newly arriving Ottawa students.',
        links: [
            { name: 'Student Guide Portal', href: '/student-guide/' },
            { name: 'International Students Hub', href: '/international/' },
            { name: 'International Student Guide', href: '/student-guide/international/' },
            { name: 'Exchange & Visiting Students', href: '/student-guide/exchange/' },
            { name: 'Ottawa Arrival & Orientation', href: '/student-guide/arrival/' },
            { name: 'Certificate Student Guide', href: '/student-guide/certificate/' },
            { name: 'Diploma Student Guide', href: '/student-guide/diploma/' },
            { name: 'Diploma Student Handbook Guide', href: '/student-guide/bachelor/' },
            { name: 'Advanced Diploma Student Handbook Guide', href: '/student-guide/master/' },
            { name: 'Student Housing & Accommodations Guide', href: '/housing/' },
            { name: 'Chat with Ambassadors & Students', href: '/student-guide/chat-with-cannoga-students/' },
        ],
    },
    {
        id: 'student-life-housing',
        title: 'Student Life & Campus Residences',
        description: 'On-campus housing, student dining, sports, and Ottawa community experience.',
        links: [
            { name: 'Student Housing & Residences', href: '/housing/' },
            { name: 'Campus Life & Community', href: '/student-life/' },
            { name: 'Campus Café & Dining Services', href: '/student-life/cafe/' },
            { name: 'Alumni Network & Guild', href: '/alumni/' },
            { name: 'Career Opportunities & Services', href: '/careers/' },
        ],
    },
    {
        id: 'institutional-policies',
        title: 'Institutional Policies & Handbooks',
        description: 'Official academic policies, student governance, code of ethics, and regulations.',
        links: [
            { name: 'Admissions Policy', href: '/admissions-policy/' },
            { name: 'Academic Regulations', href: '/academic-regulations/' },
            { name: 'Official Student Handbook', href: '/student-handbook/' },
            { name: 'Refund & Fee Withdrawal Policy', href: '/refund-withdrawal-policy/' },
            { name: 'Code of Conduct & Ethics', href: '/code-of-conduct/' },
        ],
    },
    {
        id: 'research',
        title: 'Research & Publications',
        description: 'Pioneering academic research, active projects, and scholarly publications.',
        links: [
            { name: 'Research Overview & Impact', href: '/research/' },
            { name: 'Active Research Projects', href: '/research/projects/' },
            { name: 'Research Publications & Papers', href: '/research/publications/' },
            { name: 'Innovation Hub', href: '/innovation/' },
            { name: 'Industry & External Collaboration', href: '/collaboration/' },
            { name: 'Arts & Campus Culture', href: '/art/' },
        ],
    },
    {
        id: 'about-news',
        title: 'About & Campus Information',
        description: 'Institutional background, leadership, newsroom, and campus location details.',
        links: [
            { name: 'Our History & Campus Story', href: '/about/' },
            { name: 'Leadership & Governance', href: '/about/leadership-and-governance/' },
            { name: 'Academic Schools Overview', href: '/schools/' },
            { name: 'News & Campus Events', href: '/news/' },
            { name: 'Why Study in Ottawa, Canada', href: '/news/why-study-in-ottawa-canada/' },
            { name: 'General Contact & Location', href: '/contact/' },
        ],
    },
    {
        id: 'student-portal',
        title: 'Student Portal & Self-Service Desk',
        description: 'MyCannoga student portal for course enrollment, timetables, and documents.',
        links: [
            { name: 'Student Portal Sign In', href: '/portal/account/login/' },
            { name: 'Student Portal Registration', href: '/portal/account/register/' },
            { name: 'Student Portal Dashboard', href: '/portal/dashboard/' },
            { name: 'Course Enrollment', href: '/portal/student/courses/' },
            { name: 'Timetable & Class Schedule', href: '/portal/student/timetable/' },
            { name: 'Academic Transcript & Records', href: '/portal/student/transcript/' },
            { name: 'IT Access & Accounts Desk', href: '/portal/student/it-access/' },
            { name: 'Learning Management System (LMS)', href: '/portal/student/lms/' },
            { name: 'IT & Technical Support Desk', href: '/portal/support/' },
        ],
    },
    {
        id: 'administrative-sis',
        title: 'Administrative & SIS Portals',
        description: 'Staff, faculty, and administrative Student Information System (SIS) management.',
        links: [
            { name: 'Admin Portal Login', href: '/portal/account/admin-login/' },
            { name: 'Administrative Portal Hub', href: '/admin/' },
            { name: 'Admissions Review System', href: '/admin/admissions/review/' },
            { name: 'Course Management System', href: '/admin/courses/' },
            { name: 'Faculty & Department Administration', href: '/admin/faculty/' },
            { name: 'Financial Invoices & Housing Admin', href: '/admin/finance/invoices/' },
            { name: 'Student Information System (SIS)', href: '/sis/' },
            { name: 'SIS Academic Records Admin', href: '/sis/admin/academics/' },
            { name: 'SIS Scheduling & Timetables', href: '/sis/admin/scheduling/' },
        ],
    },
    {
        id: 'legal-terms',
        title: 'Legal, Privacy & Digital Terms',
        description: 'Institutional legal terms, privacy compliance, cookie policies, and accessibility.',
        links: [
            { name: 'Privacy Policy', href: '/privacy/' },
            { name: 'Terms of Use & Agreements', href: '/terms/' },
            { name: 'Cookie Usage Policy', href: '/cookies/' },
            { name: 'Accessibility Statement', href: '/accessibility/' },
        ],
    },
];

export default async function SiteIndexPage() {
    const supabase = createStaticClient();

    const [
        { data: schools },
        { data: departments },
        { data: courses },
        { data: newsItems },
        { data: events },
    ] = await Promise.all([
        supabase.from('School').select('id, name, slug').order('name', { ascending: true }),
        supabase.from('Department').select('id, name, slug, schoolId').order('name', { ascending: true }),
        supabase.from('Course').select('id, title, slug, schoolId, degreeLevel').order('title', { ascending: true }).limit(500),
        supabase.from('News').select('id, title, slug, publishDate').eq('published', true).order('publishDate', { ascending: false }).limit(200),
        supabase.from('Event').select('id, title, slug, date').eq('published', true).order('date', { ascending: false }).limit(200),
    ]);

    const schoolsWithDepts = (schools || []).map((school) => ({
        ...school,
        departments: (departments || []).filter((d) => d.schoolId === school.id),
        courses: (courses || []).filter((c) => c.schoolId === school.id),
    }));

    return (
        <div className="bg-white min-h-screen font-sans text-black">
            {/* HERO SECTION */}
            <section className="bg-[#0a151a] text-white pt-28 pb-20 md:pt-40 md:pb-28 px-4 border-b border-slate-800">
                <div className="container mx-auto max-w-5xl">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-widest text-sky-400 mb-6">
                        <Link href="/" className="text-sky-400 hover:text-white transition-colors no-underline">HOME</Link>
                        <span className="text-slate-600">/</span>
                        <span>SITE DIRECTORY</span>
                    </div>
                    <h1 className="text-4xl md:text-6xl font-black mb-6 tracking-tight text-white leading-tight">
                        Master Site Directory
                    </h1>
                    <p className="text-lg md:text-xl text-slate-300 max-w-3xl leading-relaxed">
                        Complete directory indexing all academic schools, specialized departments, {(courses || []).length} study programs, newsroom announcements, student portals, and administrative resources across Cannoga College.
                    </p>
                </div>
            </section>

            <DliBanner />

            {/* MAIN CONTENT WITH SIDEBAR NAVIGATION */}
            <div className="container mx-auto max-w-6xl px-4 py-12 md:py-20 grid grid-cols-1 lg:grid-cols-4 gap-12">
                {/* STICKY SECTION NAV */}
                <div className="hidden lg:block lg:col-span-1">
                    <div className="sticky top-28 space-y-4 p-6 bg-slate-50 border border-slate-200 rounded-none text-xs font-bold uppercase tracking-wider text-black">
                        <p className="text-slate-400 text-[10px] pb-2 border-b border-slate-200">Directory Sections</p>
                        <nav className="flex flex-col space-y-2">
                            <a href="#schools-departments" className="hover:text-black transition-colors">01. Schools &amp; Departments</a>
                            <a href="#academic-programs" className="hover:text-black transition-colors">02. All Study Programs</a>
                            <a href="#news-events-archive" className="hover:text-black transition-colors">03. News &amp; Events</a>
                            {masterDirectory.map((cat, i) => (
                                <a key={cat.id} href={`#${cat.id}`} className="hover:text-black transition-colors truncate">
                                    {String(i + 4).padStart(2, '0')}. {cat.title}
                                </a>
                            ))}
                        </nav>
                    </div>
                </div>

                {/* DIRECTORY CONTENT BODY */}
                <div className="lg:col-span-3 space-y-14">

                    {/* 01. SCHOOLS & DEPARTMENTS FULL DIRECTORY */}
                    <section id="schools-departments" className="scroll-mt-28 border-t-2 border-[#0a151a] pt-8">
                        <div className="flex items-center gap-3 mb-3">
                            <span className="text-xs font-bold uppercase bg-[#0a151a] text-white w-8 h-8 rounded-full flex items-center justify-center shrink-0">
                                01
                            </span>
                            <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">Academic Schools &amp; Departments</h2>
                        </div>
                        <p className="text-sm text-slate-600 mb-8 pl-11">
                            Explore our {schoolsWithDepts.length} academic schools and {(departments || []).length} specialized departments driving research, innovation, and industry-aligned education in Ottawa.
                        </p>

                        <div className="pl-11 space-y-10">
                            {schoolsWithDepts.map((school) => (
                                <div key={school.id} className="space-y-3 border-b border-slate-100 pb-6">
                                    <div className="flex items-center justify-between gap-4">
                                        <h3 className="text-lg font-black text-slate-900">{school.name}</h3>
                                        <Link
                                            href={`/schools/${school.slug}/`}
                                            className="text-xs font-bold uppercase tracking-wider text-[#0a151a] hover:text-sky-700 transition-colors flex items-center gap-1 no-underline shrink-0"
                                        >
                                            View School Hub <ArrowRight size={14} weight="bold" />
                                        </Link>
                                    </div>

                                    <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 list-none p-0 m-0">
                                        {school.departments.map((dept) => (
                                            <li key={dept.id}>
                                                <Link
                                                    href={`/schools/${school.slug}/${dept.slug}/`}
                                                    className="group flex items-center justify-between text-sm font-semibold text-black hover:text-[#0a151a] py-1.5 border-b border-slate-50 transition-colors no-underline"
                                                >
                                                    <span className="group-hover:underline underline-offset-4">{dept.name}</span>
                                                    <ArrowRight size={14} weight="bold" className="text-slate-400 group-hover:text-[#0a151a] group-hover:translate-x-1 transition-all shrink-0 ml-2" />
                                                </Link>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                    </section>

                    {/* 02. ALL STUDY PROGRAMS DIRECTORY */}
                    <section id="academic-programs" className="scroll-mt-28 border-t border-slate-200 pt-8">
                        <div className="flex items-center gap-3 mb-3">
                            <span className="text-xs font-bold uppercase bg-[#0a151a] text-white w-8 h-8 rounded-full flex items-center justify-center shrink-0">
                                02
                            </span>
                            <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">All Study Programs ({(courses || []).length})</h2>
                        </div>
                        <p className="text-sm text-slate-600 mb-8 pl-11">
                            Direct links to every accredited Ontario College Certificate, Diploma, and Advanced Diploma program at Cannoga College.
                        </p>

                        <div className="pl-11 space-y-8">
                            {schoolsWithDepts
                                .filter((s) => s.courses.length > 0)
                                .map((school) => (
                                    <div key={`courses-${school.id}`} className="space-y-3 border-b border-slate-100 pb-6">
                                        <h3 className="text-base font-black text-slate-900">
                                            {school.name} <span className="text-xs font-bold text-slate-500">({school.courses.length})</span>
                                        </h3>
                                        <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 list-none p-0 m-0">
                                            {school.courses.map((course) => (
                                                <li key={course.id}>
                                                    <Link
                                                        href={`/studies/${course.slug}/`}
                                                        className="group flex items-center justify-between text-sm font-medium text-slate-800 hover:text-[#0a151a] py-1.5 border-b border-slate-50 transition-colors no-underline"
                                                    >
                                                        <span className="group-hover:underline underline-offset-4">{course.title}</span>
                                                        <ArrowRight size={13} weight="bold" className="text-slate-400 group-hover:text-[#0a151a] group-hover:translate-x-1 transition-all shrink-0 ml-2" />
                                                    </Link>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                ))}
                        </div>
                    </section>

                    {/* 03. NEWS & EVENTS ARCHIVE */}
                    <section id="news-events-archive" className="scroll-mt-28 border-t border-slate-200 pt-8">
                        <div className="flex items-center gap-3 mb-3">
                            <span className="text-xs font-bold uppercase bg-[#0a151a] text-white w-8 h-8 rounded-full flex items-center justify-center shrink-0">
                                03
                            </span>
                            <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">Newsroom &amp; Campus Events</h2>
                        </div>
                        <p className="text-sm text-slate-600 mb-6 pl-11">
                            Complete archive of published institutional news releases and campus events.
                        </p>

                        <ul className="pl-11 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2 list-none p-0 m-0">
                            {(newsItems || []).map((n) => (
                                <li key={`news-${n.id}`}>
                                    <Link
                                        href={`/news/${n.slug}/`}
                                        className="group flex items-center justify-between text-sm font-semibold text-slate-800 hover:text-[#0a151a] py-2 border-b border-slate-100 transition-colors no-underline"
                                    >
                                        <span className="group-hover:underline underline-offset-4">{n.title}</span>
                                        <ArrowRight size={14} weight="bold" className="text-slate-400 group-hover:text-[#0a151a] group-hover:translate-x-1 transition-all shrink-0 ml-2" />
                                    </Link>
                                </li>
                            ))}
                            {(events || []).map((e) => (
                                <li key={`event-${e.id}`}>
                                    <Link
                                        href={`/news/events/${e.slug}/`}
                                        className="group flex items-center justify-between text-sm font-semibold text-slate-800 hover:text-[#0a151a] py-2 border-b border-slate-100 transition-colors no-underline"
                                    >
                                        <span className="group-hover:underline underline-offset-4">{e.title}</span>
                                        <ArrowRight size={14} weight="bold" className="text-slate-400 group-hover:text-[#0a151a] group-hover:translate-x-1 transition-all shrink-0 ml-2" />
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </section>

                    {/* MASTER DIRECTORY SECTIONS */}
                    {masterDirectory.map((cat, index) => (
                        <section key={cat.id} id={cat.id} className="scroll-mt-28 border-t border-slate-200 pt-8">
                            <div className="flex items-center gap-3 mb-3">
                                <span className="text-xs font-bold uppercase bg-[#0a151a] text-white w-8 h-8 rounded-full flex items-center justify-center shrink-0">
                                    {String(index + 4).padStart(2, '0')}
                                </span>
                                <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">{cat.title}</h2>
                            </div>
                            <p className="text-sm text-slate-600 mb-6 pl-11">{cat.description}</p>

                            <ul className="pl-11 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2 list-none p-0 m-0">
                                {cat.links.map((link) => (
                                    <li key={link.href}>
                                        <Link
                                            href={link.href}
                                            className="group flex items-center justify-between text-sm font-semibold text-slate-800 hover:text-[#0a151a] py-2 border-b border-slate-100 transition-colors no-underline"
                                        >
                                            <span className="group-hover:underline underline-offset-4">{link.name}</span>
                                            <ArrowRight size={14} weight="bold" className="text-slate-400 group-hover:text-[#0a151a] group-hover:translate-x-1 transition-all shrink-0 ml-2" />
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}

                    {/* HELP CTA LINE */}
                    <div className="mt-16 pt-8 border-t-2 border-[#0a151a] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                        <div>
                            <h3 className="text-lg font-bold text-slate-900">Need Assistance Finding a Page?</h3>
                            <p className="text-sm text-slate-600">Contact our Information Services Desk for guidance navigating institutional portals.</p>
                        </div>
                        <Link
                            href="/contact/"
                            className="bg-[#0a151a] text-white px-6 py-3 font-bold text-xs uppercase tracking-wider hover:bg-slate-800 transition-colors no-underline shrink-0"
                        >
                            Contact Support Desk →
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    );
}
