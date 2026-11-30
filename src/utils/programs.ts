import { getTuitionFeeSync } from '@/utils/tuition';
import { getCIPCode } from '@/utils/cip-codes';

export interface ProgramItem {
    id: string;
    code?: string;
    cip_code?: string;
    name: string;
    level: 'Certificate' | 'Diploma' | 'Advanced Diploma';
    school: string;
    schoolSlug?: string;
    duration: string;
    credits: number;
    coop: boolean;
    pgwp: boolean;
    tuitionDomestic: string;
    tuitionInternational: string;
    href: string;
    description: string;
}

export const formatTuitionLabel = (level: string, isDomestic: boolean) =>
    `$${getTuitionFeeSync(level, undefined, isDomestic).toLocaleString('en-US')}/yr`;

export function mapCourseRowToProgramItem(item: any): ProgramItem {
    const schoolObj = Array.isArray(item.School) ? item.School[0] : item.School;
    const schoolName = schoolObj?.name || 'School of Academic Studies';
    const schoolSlug = schoolObj?.slug;
    const levelFormatted: 'Certificate' | 'Diploma' | 'Advanced Diploma' = item.degreeLevel
        ? (item.degreeLevel === 'MASTER' || item.degreeLevel === 'ADVANCED_DIPLOMA')
            ? 'Advanced Diploma'
            : item.degreeLevel === 'CERTIFICATE'
                ? 'Certificate'
                : 'Diploma'
        : 'Diploma';

    const domesticTuition = formatTuitionLabel(levelFormatted, true);
    const intlTuition = formatTuitionLabel(levelFormatted, false);
    const isPgwpEligible = levelFormatted === 'Advanced Diploma' || levelFormatted === 'Diploma';

    return {
        id: item.id,
        code: item.code || 'CAN-100',
        cip_code: item.cip_code || getCIPCode({ title: item.title, degreeLevel: item.degreeLevel }),
        name: item.title,
        level: levelFormatted,
        school: schoolName,
        schoolSlug,
        duration: item.duration || '2 Years',
        credits: Number(item.credits) || (levelFormatted === 'Advanced Diploma' ? 90 : 60),
        coop: true,
        pgwp: isPgwpEligible,
        tuitionDomestic: domesticTuition,
        tuitionInternational: intlTuition,
        href: `/studies/${item.slug}/`,
        description: item.description || `${item.title} program at Cannoga College.`,
    };
}
