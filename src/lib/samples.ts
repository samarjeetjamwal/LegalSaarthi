export interface SampleDocument {
  id: string;
  label: string;
  shortDesc: string;
  category: string;
  content: string;
}

export const SAMPLE_DOCUMENTS: SampleDocument[] = [
  {
    id: 'rental',
    label: 'Rental Agreement',
    shortDesc: '11-month flat lease · Bengaluru',
    category: 'Rental Agreement',
    content: `LEAVE AND LICENCE AGREEMENT (11 MONTHS)

This Agreement is made at Bengaluru on 1st January 2027 between Mr. Rajesh Kulkarni (hereinafter called the "LICENSOR") and Ms. Ananya Sharma (hereinafter called the "LICENSEE").

1. MONTHLY RENT & ESCALATION: The Licensee shall pay a monthly rent of Rs. 32,000 (Rupees Thirty-Two Thousand Only) on or before the 5th day of every English calendar month. Late payment beyond the 7th day shall attract a penalty of Rs. 500 per day. Upon renewal after 11 months, the rent shall automatically escalate by 10% without requiring fresh written consent.

2. SECURITY DEPOSIT: The Licensee has paid an interest-free refundable security deposit of Rs. 1,60,000 (equivalent to 5 months' rent). The deposit shall be refunded within 45 days of vacating the premises, after deducting: (a) unpaid electricity, water, and society maintenance dues, (b) a mandatory fixed painting and deep-cleaning charge equivalent to one full month's rent (Rs. 32,000) irrespective of actual wear and tear, and (c) any repair costs assessed solely by the Licensor.

3. LOCK-IN PERIOD: There shall be a mandatory lock-in period of 6 (six) months for the Licensee only. If the Licensee vacates the premises prior to completing 6 months, the Licensor shall forfeit two months' rent from the security deposit as liquidated damages. The Licensor reserves the right to terminate this agreement at any time by giving 30 days' written notice.

4. NOTICE PERIOD: Post lock-in, the Licensee must serve a minimum of 2 (two) months' written notice via email or registered post prior to vacating. In lieu of notice, 2 months' rent shall be deducted from the security deposit.

5. SUB-LETTING & GUESTS: The Licensee shall not sub-let the premises or host overnight guests for more than 5 consecutive days without prior written approval from the Licensor.

6. JURISDICTION: Any dispute arising out of this Agreement shall be subject to the exclusive jurisdiction of the civil courts at Bengaluru.`,
  },
  {
    id: 'gst',
    label: 'GST Notice',
    shortDesc: 'DRC-01 discrepancy notice · ITC mismatch',
    category: 'GST Notice',
    content: `GOVERNMENT OF INDIA / STATE TAX DEPARTMENT
FORM GST DRC-01 — SHOW CAUSE NOTICE UNDER SECTION 73(1) OF THE CGST/SGST ACT, 2017

Reference No.: ZD270127048291A
Date of Issue: 18th January 2027
To: M/s Verma Traders (GSTIN: 27AABCV4921M1Z5)
Tax Period: Financial Year 2024–25

Subject: Discrepancy in Input Tax Credit (ITC) availed in GSTR-3B vis-à-vis auto-populated GSTR-2B.

1. FACTS OF THE CASE: Upon automated scrutiny of returns filed for FY 2024–25, it is observed that the taxpayer availed Input Tax Credit amounting to Rs. 14,82,400 in Form GSTR-3B, whereas eligible ITC reflected in Form GSTR-2B stands at Rs. 12,35,000. This has resulted in an alleged excess ITC claim of Rs. 2,47,400 (CGST: Rs. 1,23,700 | SGST: Rs. 1,23,700).

2. TAX, INTEREST & PENALTY PROPOSED: You are hereby called upon to show cause why:
(a) Rs. 2,47,400 should not be demanded and recovered under Section 73(1) read with Section 16(2)(aa) of the CGST Act;
(b) Interest at the rate of 18% per annum (or 24% per annum if found wrongly availed and utilised) should not be charged under Section 50 from the date of availment until payment;
(c) A penalty of 10% of the tax amount (Rs. 24,740) or Rs. 10,000, whichever is higher, should not be levied if payment is not made within 30 days of this notice.

3. REPLY & PERSONAL HEARING: You are directed to submit your written reply electronically in Form GST DRC-06 on the GST Common Portal within 15 (fifteen) days from the date of receipt of this notice along with supplier invoices, e-way bills, and bank payment proofs. Failure to reply or appear for the personal hearing scheduled on 10th February 2027 will result in an ex-parte adjudication order without further notice.`,
  },
  {
    id: 'offer',
    label: 'Offer Letter',
    shortDesc: 'Employment agreement · Hyderabad IT role',
    category: 'Offer Letter',
    content: `OFFER OF EMPLOYMENT — SENIOR SOFTWARE ANALYST
Northstar Systems India Pvt. Ltd., Hyderabad

Dear Mr. Karthik Nair,

We are pleased to offer you the position of Senior Software Analyst with Northstar Systems India Pvt. Ltd.

1. COMPENSATION: Your Total Cost to Company (CTC) will be Rs. 14,00,000 per annum, consisting of Rs. 10,50,000 fixed salary (including employer PF contribution of Rs. 21,600 and gratuity provision) and Rs. 3,50,000 discretionary annual performance variable pay. Variable pay is payable strictly at management's discretion and only if the employee is on active payroll and not serving notice on the payout date.

2. PROBATION & NOTICE PERIOD: You will be on probation for 6 months. During probation, the Company may terminate your services with 7 days' notice without assigning reason, whereas you must give 30 days' notice. Post confirmation, the notice period is 90 (ninety) days from the Employee's side. Waiver of notice period is solely at the Company's discretion; shortfall recovery shall be calculated on gross monthly salary (not basic salary).

3. TRAINING BOND & RECOVERY: You agree to serve the Company for a minimum period of 24 months from joining. If you resign prior to completing 24 months for any reason, you shall pay Rs. 2,00,000 as liquidated damages towards onboarding, laptop provisioning, and internal orientation expenses.

4. INTELLECTUAL PROPERTY & NON-COMPETE: All code, designs, ideas, or inventions created by you during employment—whether during office hours or on personal devices—shall remain the sole property of the Company. Further, for 12 months following exit, you agree not to join any direct competitor or solicit any client or employee of the Company anywhere in India.

5. ARBITRATION & GOVERNING LAW: All disputes shall be referred to a sole arbitrator appointed unilaterally by the Company in Hyderabad.`,
  },
  {
    id: 'loan',
    label: 'Loan Contract',
    shortDesc: 'Personal / MSME term loan · NBFC',
    category: 'Loan Contract',
    content: `KEY FACT STATEMENT & TERM LOAN AGREEMENT
FinServe Capital NBFC Ltd.

Borrower: M/s Priya Textiles / Ms. Priya Menon
Sanctioned Amount: Rs. 8,00,000 (Rupees Eight Lakhs Only)
Tenure: 36 Months

1. INTEREST RATE & PROCESSING FEES: The loan carries a floating interest rate linked to the Lender's Internal Benchmark Rate (IBLR), currently 14.5% per annum reducing balance. The Lender may revise the IBLR upwards or downwards unilaterally with 15 days' notice via SMS. A non-refundable processing fee of 3% (Rs. 24,000) plus GST and documentation charges of Rs. 4,500 shall be deducted upfront before disbursement.

2. REPAYMENT & DEFAULT CHARGES: Repayment shall be via monthly EMI of Rs. 27,536 auto-debited via e-NACH on the 3rd of each month. Any ECS/NACH mandate bounce shall attract Rs. 750 plus GST per bounce, in addition to penal charges at 3% per month (36% per annum) on the overdue instalment from the due date until actual realization.

3. FORECLOSURE & PREPAYMENT: Part-prepayment is not permitted during the first 12 months. Thereafter, foreclosure or full prepayment before completion of 36 months shall attract a foreclosure fee of 5% of the outstanding principal balance plus applicable GST, even if paid from the Borrower's own funds.

4. CROSS-DEFAULT & ACCELERATION: Default on any other loan or credit card availed by the Borrower from any bank or NBFC shall constitute an Event of Default under this Agreement, entitling the Lender to recall the entire outstanding amount immediately with 7 days' notice and initiate recovery proceedings or report to credit bureaus (CIBIL/Experian).`,
  },
];
