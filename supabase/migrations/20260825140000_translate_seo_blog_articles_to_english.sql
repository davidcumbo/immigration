-- Translates the 10 SEO blog articles seeded in 20260824000000_seed_seo_blog_articles.sql
-- from Portuguese to English (title, slug, content, summary, category, author_name).
-- Matched by the original Portuguese slug, which is unique and stable.

UPDATE public.blog_posts SET
  title = 'How to Get a Portuguese NIF While Living Abroad: Complete Guide',
  slug = 'how-to-get-portuguese-nif-while-abroad-guide',
  category = 'Documents',
  author_name = 'HIMMIH Team',
  summary = $sum1$The Tax Identification Number is the first document every future immigrant to Portugal needs. See who can get it remotely, what documents to gather, and the most common mistakes.$sum1$,
  content = $body1$# How to Get a Portuguese NIF While Living Abroad: Complete Guide

The Tax Identification Number (NIF) is, in practice, the gateway to any immigration process in Portugal. Without it you can't open a bank account, sign a lease, get a mobile phone plan, enroll your children in school, or even submit a visa application in many cases. That's why it's usually the very first step, even before leaving your home country.

This guide explains who can apply for a NIF remotely, what documents you'll need, and how to avoid the mistakes that delay the process the most.

## What is the NIF and what is it for

The NIF is a unique number issued by the Portuguese Tax and Customs Authority (AT) that identifies every taxpayer before the Portuguese State. Any individual or legal entity with any kind of relationship to the Portuguese economy needs one, even before actually living in the country.

> Important note: having a NIF does not mean having a residence permit. These are completely separate processes: the NIF is a tax matter, while a visa or residence permit is an immigration matter. One does not replace the other.

## Who can apply for a NIF without being in Portugal

Citizens from outside the European Union who don't yet have Portuguese residency are required to appoint a tax representative — a person or entity based in Portugal responsible for representing the applicant before the Tax Authority. EU, European Economic Area, or Swiss citizens can, in many cases, apply for a NIF directly, without a representative.

There are three main ways to get a NIF remotely:

1. Through a Portuguese lawyer or solicitor acting as tax representative, who submits the application on your behalf.
2. Through companies that specialize in remote NIF applications, which charge a service fee that already includes acting as your tax representative.
3. In person at a Portuguese consulate in your home country, where this service is available — usually the slowest option, but without an intermediary fee.

## Documents usually required

- Copy of a valid passport or national ID card.
- Proof of address in your home country (utility bill, recent bank statement, etc.).
- Tax representative appointment form, when applicable.
- Power of attorney, if applying through a lawyer or specialized service.

## Common mistakes that delay the process

- Sending a proof of address older than three months.
- Signing the power of attorney with a name that doesn't exactly match the one on your passport.
- Not notifying your tax representative when you move, which can lead to missed tax notices and fines.
- Confusing the NIF with the Social Security Number (NISS), which is only issued after you have a work contract or residence registration.

## After getting your NIF: what to do next

Once you have your NIF, the next step is usually opening a Portuguese bank account (many banks already allow remote account opening for future residents) and, depending on the visa you're pursuing, gathering proof of income and a lease agreement — documents that most Portuguese residence visas require.

If you're still not sure which visa fits your situation, the Documents tab of your Journey in HIMMIH automatically organizes the list of what you need, in the right order, and you can always talk to one of the platform's [immigration specialists for Portugal](/specialists) to validate your specific case before moving forward.
$body1$
WHERE slug = 'como-tirar-nif-portugal-sem-estar-no-pais';

UPDATE public.blog_posts SET
  title = 'U.S. Green Card: the Main Legal Paths to Permanent Residency',
  slug = 'us-green-card-legal-paths-permanent-residency',
  category = 'Visas',
  author_name = 'HIMMIH Team',
  summary = $sum2$There are several ways to get a Green Card: through family, employment, investment, or the Diversity Visa lottery. Understand the differences and which one may be fastest for your case.$sum2$,
  content = $body2$# U.S. Green Card: the Main Legal Paths to Permanent Residency

The "Green Card" is the popular name for the U.S. Permanent Resident Card, the document that lets you live and work in the country indefinitely, with a clear path to U.S. citizenship down the line. Contrary to what many people think, there isn't a single, generic Green Card: there are several categories, each with its own requirements, waiting times, and approval rates.

## 1. Green Card through family reunification

This is the most commonly used path. U.S. citizens can petition for a Green Card for a spouse, children, parents, and siblings. Permanent residents (Green Card holders) can petition for a spouse and unmarried children, but with much longer waiting lists, especially for siblings and adult children.

> Tip: waiting times vary enormously depending on the family relationship and the applicant's country of origin — in some cases it can take more than ten years. Always check the exact category and the current priority date in the State Department's Visa Bulletin.

## 2. Green Card through employment (EB-1 to EB-5)

Split into five main categories:

- EB-1: individuals with extraordinary ability, outstanding professors and researchers, or multinational executives being transferred.
- EB-2: professionals with a master's or doctoral degree, or proven exceptional ability; usually requires a job offer and labor certification (PERM), unless waived through a National Interest Waiver (NIW).
- EB-3: skilled workers, professionals with a bachelor's degree, and general workers.
- EB-4: special categories (religious workers, certain foreign government employees, among others).
- EB-5: investors who put the required minimum capital into a business that creates U.S. jobs.

## 3. Diversity Visa (visa lottery)

Every year, the U.S. government awards up to 55,000 Green Cards through a lottery among citizens of countries with historically low rates of immigration to the U.S. Registration is free and done directly on the State Department's official website — be wary of any service that charges a fee to "guarantee" your entry or the result.

## 4. Green Card through asylum or humanitarian protection

Anyone granted asylum or refugee status in the U.S. can apply for a Green Card one year after receiving that protection, as long as they still meet the legal requirements.

## General steps in the process

1. Identify the correct category for your profile.
2. File the initial petition (I-130 for family, I-140 for employment, among others).
3. Wait for the priority date to become current, when applicable.
4. Adjustment of status (if already legally in the U.S.) or consular processing (if outside the country).
5. Interview, medical exam, and final decision.

## Mistakes that delay the application the most

- Submitting outdated forms or paying the wrong fees.
- Not responding on time to a Request for Evidence (RFE).
- Traveling outside the U.S. without reentry authorization during the adjustment of status process.

Each category has its own rules, and the process can change frequently depending on current immigration policy. Before moving forward, it's worth talking to one of the platform's [U.S. immigration specialists](/specialists) to confirm which path is really the fastest and safest for your profile.
$body2$
WHERE slug = 'green-card-eua-caminhos-legais-residencia-permanente';

UPDATE public.blog_posts SET
  title = 'UK Skilled Worker Visa: Requirements and How to Apply',
  slug = 'uk-skilled-worker-visa-requirements-how-to-apply',
  category = 'Work',
  author_name = 'HIMMIH Team',
  summary = $sum3$The Skilled Worker visa is now the main route to working legally in the UK. See the points requirements, minimum salary, and who can sponsor your visa.$sum3$,
  content = $body3$# UK Skilled Worker Visa: Requirements and How to Apply

Since Brexit, the United Kingdom no longer grants free movement to EU citizens and now treats all work visa applicants the same way, through a points-based system. The Skilled Worker visa is today the main route for anyone who wants to work legally in the country.

## How the points system works

To be approved, applicants need to score 70 points, split between mandatory and tradeable requirements:

- Job offer from a licensed sponsor (mandatory, 20 points).
- Role at the required skill level, RQF 3 or above (mandatory, 20 points).
- Required English level, usually B1 (mandatory, 10 points).
- Minimum salary: the remaining 20 points come from the salary offered, which must meet both the general minimum (updated annually) and the specific going rate for that occupation. Lower salaries may still be accepted for shortage occupations or for candidates with a relevant PhD.

## Who can sponsor the visa

Only companies holding a Sponsor Licence issued by the Home Office can hire through this visa. It's the company that issues the Certificate of Sponsorship (CoS), a document required to submit the application. Before accepting any UK job offer, it's worth checking whether the company appears on the official register of licensed sponsors published by the UK government.

> Warning: no legitimate company will ask a candidate to pay for the sponsor licence or to "guarantee" a CoS. That kind of request is a sign of fraud.

## Documents usually required

1. Valid Certificate of Sponsorship, with its reference number.
2. Valid passport.
3. Proof of English proficiency (a recognized test or a degree taught in English).
4. Proof of sufficient funds, unless exempt because the sponsor confirms they'll cover your first months.
5. Criminal record certificate, required for certain professions such as healthcare and education.

## Rights the visa grants

The Skilled Worker visa allows you to bring a spouse and dependent children, and time spent on it counts toward an application for Indefinite Leave to Remain, usually after five continuous years in the country, subject to meeting absence and conduct requirements.

## Alternatives worth considering

Anyone who doesn't fit the classic Skilled Worker profile can also look into the Health and Care Worker visa (for healthcare professionals, with reduced fees), the Global Talent visa (for recognized leaders in science, technology, arts, or academia, with no sponsor required), or the Graduate visa, for those who completed a degree in the UK.

Each route has its own timelines, costs, and requirements, and UK immigration rules change regularly. Before accepting a job offer or paying any fee, confirm the current requirements with one of the platform's [UK immigration specialists](/specialists).
$body3$
WHERE slug = 'skilled-worker-visa-reino-unido-requisitos';

UPDATE public.blog_posts SET
  title = 'Cost of Living in Portugal in 2026: How Much You Need to Emigrate Safely',
  slug = 'cost-of-living-portugal-2026-how-much-you-need',
  category = 'Life Abroad',
  author_name = 'HIMMIH Team',
  summary = $sum4$Rent, food, transport, and healthcare: a realistic estimate of the cost of living in Portugal by city, and how much is worth having saved before you move.$sum4$,
  content = $body4$# Cost of Living in Portugal in 2026: How Much You Need to Emigrate Safely

One of the most common questions from people thinking about emigrating to Portugal is: how much money do I need to live safely? The answer changes a lot depending on the city, your lifestyle, and whether you live alone or with family, but there's a realistic reference point.

## Housing: the biggest monthly cost

Rent is by far the biggest expense in most Portuguese budgets, especially in Lisbon and Porto:

- Lisbon: a T1 (one-bedroom apartment) outside the city center usually ranges from €800 to €1,200; in the center, prices go up significantly.
- Porto: generally 15% to 25% cheaper than Lisbon for the same type of property.
- Mid-sized cities and inland areas (Braga, Coimbra, Aveiro, Faro outside peak season): it's usually possible to find a T1 for €500 to €750.

> Tip: always ask for a formal lease agreement and a rent receipt. Besides being a legal protection for the tenant, it's frequently required for visa applications and for registering your address with the tax authority.

## Food and groceries

A couple with moderate habits usually spends between €300 and €450 per month on groceries. Eating out is relatively affordable outside tourist areas: a daily set menu at a popular restaurant costs around €8 to €12.

## Transportation

Monthly public transport passes in major cities (metro, bus, urban train) usually cost between €30 and €40, with significant discounts for people under 23 and for retirees. Anyone who doesn't need a car can get by well without one in the main cities.

## Healthcare

The National Health Service (SNS) is available to legal residents, with low co-payments for appointments and exams. Many people still choose supplementary private health insurance, which usually costs between €30 and €80 per month per person, depending on age and coverage.

## Monthly estimate by profile

1. Single person, mid-sized city: about €1,100 to €1,400 (rent, food, transport, and fixed expenses).
2. Couple with no children, Lisbon or Porto: about €1,800 to €2,400.
3. Family with two children, mid-sized city: about €2,200 to €3,000, factoring in daycare or school as well.

These figures are general estimates and vary with exchange rates, inflation, and each family's lifestyle — they're a starting point, not a guarantee.

## How much is worth having saved before you travel

Beyond the monthly budget, it's wise to arrive with a reserve equal to at least three to six months of expenses, to cover the adjustment period, any delays in finding a job, and upfront costs like a rental deposit (usually one to three months' rent) and basic furniture.

To organize your budget in a personalized way and compare cities, the Planning tab of your Journey in HIMMIH helps you build a realistic financial plan before you move.
$body4$
WHERE slug = 'custo-de-vida-em-portugal-quanto-precisa-para-emigrar';

UPDATE public.blog_posts SET
  title = 'How to Validate Your Degree Abroad: A Guide to Qualification Recognition',
  slug = 'how-to-validate-degree-abroad-qualification-recognition',
  category = 'Education',
  author_name = 'HIMMIH Team',
  summary = $sum5$Working in your field abroad usually requires getting your degree validated first. See how academic and professional recognition works in the main destination countries.$sum5$,
  content = $body5$# How to Validate Your Degree Abroad: A Guide to Qualification Recognition

One of the most underestimated steps for anyone emigrating is getting their degree recognized in the destination country. Without that recognition, even experienced professionals can be barred from practicing their profession, applying for skilled positions, or even earning points in qualification-based immigration processes.

## Why recognition is necessary

Every country has its own education system, and there's no automatic recognition between most countries. The validation process compares your degree to the local equivalent and determines whether it's fully recognized, partially recognized, or requires extra steps, such as additional coursework, a proficiency exam, or a supervised internship.

> Note: regulated professions, such as medicine, engineering, law, architecture, or nursing, usually have stricter and longer recognition processes than unregulated fields.

## Types of recognition

1. Academic recognition: confirms that your degree corresponds to a certain academic level (bachelor's, master's, doctorate), useful for continuing your studies or for qualification-based immigration processes.
2. Professional recognition: confirms that you're qualified to legally practice your profession in the destination country, usually required by professional boards.

## How it works in some of the main destinations

- Canada: the Educational Credential Assessment (ECA) is carried out by recognized agencies such as WES (World Education Services), and is required to earn points under Express Entry.
- Portugal: recognition is handled by Portuguese universities or, for higher-level degrees, also by the Directorate-General for Higher Education, depending on the type of recognition sought.
- United States: there's no single federal body; the assessment is usually done by accredited private agencies, as required by the employer, university, or professional board.
- United Kingdom: UK ENIC is the body responsible for comparing international qualifications to the British system.

## Documents usually required

- Diploma and full academic transcript, often with an Apostille.
- Certified/sworn translation into the destination country's language.
- Course syllabi or programs, for more detailed processes.
- Proof of enrollment at the original institution.

## Most common mistakes

- Waiting to apply for recognition until after already being in the country, delaying entry into the skilled job market.
- Not getting documents apostilled in the home country before traveling, which can force you to resend everything by international mail later.
- Translating documents with a non-certified translator, invalidating the application.

Start the recognition process while still in your home country whenever possible — many applications can be submitted remotely. The Documents tab of your Journey in HIMMIH helps you organize this checklist before you travel.
$body5$
WHERE slug = 'como-validar-diploma-no-exterior-reconhecimento-qualificacoes';

UPDATE public.blog_posts SET
  title = 'Portuguese Citizenship by Residency Period: Timeline, Requirements, and Step by Step',
  slug = 'portuguese-citizenship-by-residency-requirements',
  category = 'Citizenship',
  author_name = 'HIMMIH Team',
  summary = $sum6$After living legally in Portugal for the minimum required period, you can apply for Portuguese citizenship. See the requirements, documents, and the Portuguese language exam required.$sum6$,
  content = $body6$# Portuguese Citizenship by Residency Period: Timeline, Requirements, and Step by Step

Portugal is one of the European countries with one of the clearest paths to citizenship through legal residency time. After meeting the minimum period, a resident can apply for Portuguese citizenship without having to give up their original nationality, since Portugal allows dual citizenship.

## What is the minimum period required

The general rule requires five years of legal, continuous residency in Portugal. It's essential that this time is counted from the date a valid residence permit was issued, not from when the visa application was submitted.

> Warning: long, unjustified interruptions in residency can affect how this period is counted. Always keep proof of address and time spent in the country over the years.

## Main requirements

1. Proven legal residency for the minimum required period, with a valid residence permit.
2. Sufficient knowledge of the Portuguese language, proven through the CIPLE exam (A2 level) or other means provided by law, such as school certificates in Portuguese.
3. No conviction for a crime punishable by three years or more in prison.
4. An effective connection to the national community, assessed based on the documents submitted overall.

## Documents usually required

- Birth certificate, with an Apostille and translation, when applicable.
- Criminal record certificate from your home country and from Portugal.
- Proof of a valid residence permit throughout the entire period.
- Portuguese language certificate (CIPLE or equivalent).
- Proof of address in Portugal.

## Where and how to submit the application

The application is submitted to the Institute of Registries and Notary Affairs (IRN), either in person or through a lawyer with power of attorney. Due to the high volume of applications in recent years, processing times have varied significantly, so it's always worth checking the current queue status before planning anything that depends on the new document, such as travel.

## After approval

Once citizenship is approved, the new Portuguese citizen can request a Citizen Card and a Portuguese passport, which grants free movement throughout the Schengen Area and the right to live, work, and study in any European Union country.

## Other paths to Portuguese citizenship

Besides residency time, there are other possible paths, such as marriage or civil partnership with a Portuguese citizen, descent from Portuguese citizens, or naturalization for descendants of Sephardic Jews expelled from Portugal, each with its own requirements and timelines.

Since citizenship law is reviewed regularly, always confirm the current requirements with a [Portuguese citizenship specialist](/specialists) before gathering your documents.
$body6$
WHERE slug = 'cidadania-portuguesa-por-tempo-de-residencia-requisitos';

UPDATE public.blog_posts SET
  title = 'Renting a Home Abroad as a Foreigner: How to Avoid Scams and Get a Lease',
  slug = 'renting-a-home-abroad-as-a-foreigner-avoid-scams',
  category = 'Housing',
  author_name = 'HIMMIH Team',
  summary = $sum7$Without local credit history, many immigrants struggle to rent a home. See how the process works, what documents are usually required, and how to spot fraudulent listings.$sum7$,
  content = $body7$# Renting a Home Abroad as a Foreigner: How to Avoid Scams and Get a Lease

Finding housing is usually one of the biggest logistical challenges for anyone who has just arrived in a new country. Without local credit history, without a local guarantor, and often without even being able to view the property in person before moving, the process can seem complicated — but following a few basic precautions avoids most of the problems.

## Documents landlords usually ask for

- Valid passport or ID document.
- Proof of income (work contract, bank statements, or an employer letter).
- Local tax identification number (such as the NIF in Portugal).
- References from previous landlords, when available.
- A local guarantor or a larger security deposit, when there's no local credit history.

## Alternatives when you have no credit history

1. Offer a larger deposit: instead of one month, offering two or three months' rent upfront usually reassures the landlord.
2. Show financial reserves: bank statements showing enough funds to cover several months of rent help make up for the lack of local history.
3. Use platforms or agencies that specialize in renting to foreigners and newly arrived immigrants, who already deal with this type of tenant regularly.
4. Start with temporary housing (a room, an aparthotel, or a short-term rental) while you sort out your paperwork and view properties in person.

> Tip: whenever possible, avoid signing a long-term lease without viewing the property, or without having someone you trust view it for you.

## Warning signs of a scam

- A landlord who is only available from abroad and refuses any video call or in-person visit by a third party.
- A request for upfront payment by international transfer before signing any contract or seeing the property.
- A price well below the area average, with no plausible explanation.
- A listing with photos that appear on other sites with different addresses or names.
- Pressure to decide quickly, "before someone else rents it."

## What to check before signing

- Whether the contract is in the name of the property's actual owner — ask to see the property deed or an equivalent document, when possible.
- Whether everything discussed (price, duration, included expenses) is written into the contract.
- Whether there's a signed inventory of the property's and furniture's condition, to avoid disputes when getting your deposit back.

Finding housing is easier when you already have a support network at your destination. The platform's Housing tab gathers verified listings, and [immigrant communities](/community-groups) by country and city are a great source of recommendations for neighborhoods and trustworthy landlords.
$body7$
WHERE slug = 'alugar-casa-no-exterior-sendo-estrangeiro-como-evitar-golpes';

UPDATE public.blog_posts SET
  title = 'Digital Nomad Visas: Comparing the Best Countries for Remote Work',
  slug = 'digital-nomad-visas-comparing-best-countries-remote-work',
  category = 'Work',
  author_name = 'HIMMIH Team',
  summary = $sum8$More and more countries are offering visas specifically for remote workers. See how to compare minimum income, taxes, and duration across the main destinations.$sum8$,
  content = $body8$# Digital Nomad Visas: Comparing the Best Countries for Remote Work

Remote work has opened the door to a new visa category: the digital nomad visa, designed for people who work for a company or clients outside the country where they want to live. Dozens of countries now offer this type of visa, each with its own rules on minimum income, taxes, and duration.

## How it generally works

Unlike a traditional work visa, a digital nomad visa doesn't require a local employer — the applicant keeps working for a company or clients outside the destination country. The core requirement is usually proving a minimum monthly income through remote employment, a foreign work contract, or freelance/self-employed activity.

## Comparing popular destinations

- Portugal (D8 visa): approximate minimum income of four times the national minimum wage; initially valid for one year, renewable, with a possible path to permanent residency and later citizenship.
- Spain: requires a clearly defined minimum monthly income, with a discount for additional dependents; also offers a reduced special tax regime for the first few years for those who qualify.
- Croatia: one of Europe's best-known digital nomad visas, exempting foreign income from tax for the duration of the visa, but with no direct path to permanent residency from it.
- Estonia: a pioneer of the concept, with a simple digital application process, but a comparatively higher minimum income requirement.
- Brazil: a digital nomad visa initially valid for one year, renewable, with no complex tax reciprocity requirement.

> Warning: minimum income requirements and tax exemptions change frequently from country to country and year to year. Always check the current figures before deciding, since the numbers shift with inflation and each government's policy.

## What to consider before choosing a destination

1. Tax situation: some visas guarantee an exemption or reduction on foreign income tax, others don't. It's also worth understanding your home country's tax rules to avoid double taxation.
2. Real cost of living: a low minimum income requirement doesn't necessarily mean a cheaper destination — always compare it against housing and service costs in that country.
3. Long-term residency path: not all digital nomad visas later allow you to apply for permanent residency or citizenship; if that's your goal, choose a country whose visa offers that bridge.
4. Community and infrastructure: stable internet, an immigrant community, and a time zone compatible with your clients or employer are practical factors that are often overlooked.

## Documents usually required

- Proof of monthly income (contract, bank statements, or invoices issued as a freelancer).
- Valid international health insurance for the destination country.
- Criminal record certificate.
- Proof of accommodation in the destination country, in many cases.

Each country revises these rules regularly, so it's always worth confirming current figures with a [specialist](/specialists) before deciding. The platform's Destinations tab gathers up-to-date information by country to help with this comparison.
$body8$
WHERE slug = 'vistos-de-nomada-digital-comparacao-melhores-paises';

UPDATE public.blog_posts SET
  title = 'Opening a Bank Account Abroad as an Immigrant: Documents and How to Choose a Bank',
  slug = 'opening-bank-account-abroad-as-immigrant-how-to-choose',
  category = 'Finance',
  author_name = 'HIMMIH Team',
  summary = $sum9$Having a local bank account is essential for receiving your salary, paying rent, and building financial history. See what documents banks usually require and how to choose between a traditional or digital bank.$sum9$,
  content = $body9$# Opening a Bank Account Abroad as an Immigrant: Documents and How to Choose a Bank

Having a local bank account is one of the first practical steps in any immigration process — without it, you can't receive your salary, pay rent by transfer, sign up for services, or build credit history in your new country.

## Documents usually required

- Valid passport or ID document.
- Local tax identification number (NIF, ITIN, SIN, depending on the destination).
- Proof of address, which can be a challenge for someone who just arrived; many banks accept a temporary lease agreement or an employer letter as an initial alternative.
- Proof of legal status in the country (visa, residence permit, or, at some digital banks, just a passport, for accounts with limited features).
- Proof of income or a work contract, at some traditional banks.

> Tip: always bring more documents than the bank's official list asks for — different branches of the same bank sometimes ask for slightly different things, and it's faster to have everything on hand than to come back another day.

## Traditional bank or digital bank?

Traditional banks usually require more documentation and, in some cases, proof of an already-local address, but they offer a wider range of products, such as mortgages, credit cards with credit history, and in-person support.

Digital banks and fintechs usually have a simpler account opening process and, in many cases, let you open an account even before arriving in the destination country — useful for transferring money and having a card ready on arrival, but they don't always fully replace a traditional bank account for credit, salary, or rental purposes.

## How this affects other processes

In the early stages, many immigrants choose to combine both: a fintech to move money safely even from their home country, and a local traditional bank once they've gathered all the paperwork, to start building banking and credit history — important later for renting a home, financing a car, or applying for a mortgage.

## Most common mistakes

1. Waiting until arriving in the country to start organizing paperwork, unnecessarily delaying your first paycheck or signing your lease.
2. Choosing a bank just because the name is familiar, without comparing account maintenance fees, international transfer costs, and minimum balance requirements.
3. Not notifying your home bank about your change of tax residency, which can cause tax issues in both countries.

Sorting out this financial piece before you travel saves time and stress in the first few weeks. The Documents tab of your Journey in HIMMIH helps you build this checklist in the right order, and you can always clear up specific questions with one of the platform's [specialists](/specialists).
$body9$
WHERE slug = 'abrir-conta-bancaria-no-exterior-sendo-imigrante';

UPDATE public.blog_posts SET
  title = 'Emigration Documents Checklist: What to Prepare Before You Travel',
  slug = 'emigration-documents-checklist-what-to-prepare',
  category = 'Documents',
  author_name = 'HIMMIH Team',
  summary = $sum10$An organized list of the documents most immigration processes require, split between what to handle in your home country and what to handle once you arrive.$sum10$,
  content = $body10$# Emigration Documents Checklist: What to Prepare Before You Travel

Organizing your paperwork ahead of time is what most separates a smooth immigration process from one full of setbacks. This checklist gathers the documents most processes require — the exact list varies by destination country and visa type, but it's a solid starting point.

## Before leaving your home country

1. Valid passport: make sure it's valid for at least six months beyond your expected arrival date, a common requirement in many countries.
2. Birth certificate, with an Apostille when the destination country requires it.
3. Criminal record certificate, recently issued (most countries only accept a document issued within the last few months).
4. Marriage certificate, if applicable, also apostilled.
5. Academic transcripts and diplomas, with certified translation and, if needed, a recognition process already underway.
6. International vaccination record, required by some countries depending on your point of origin.
7. International driving permit, useful even if you don't plan to drive right away.
8. Proof of funds: bank statements from the last few months, often required to prove financial capacity.

> Tip: getting documents apostilled is usually faster and cheaper while still in your home country. Doing it after you've already arrived at your destination, by international mail, usually takes much longer and costs more.

## Once in the destination country

1. Local tax identification number (NIF, ITIN, SIN, TFN, depending on the country).
2. Address registration and proof of residency.
3. Opening a local bank account.
4. Social security number, usually issued after residency registration or a work contract.
5. Health card or registration with the local health system, when the country has a public system.
6. Physical residence permit, when the initial visa is just an entry authorization.

## Documents specific to your purpose

- Work: work contract, formal offer from the employer, or sponsorship certificate, depending on the country.
- Study: acceptance letter from the educational institution, proof of paid tuition or scholarship.
- Family: marriage or civil partnership certificate, children's birth certificates, proof of the relationship with the family member already living in the country.
- Entrepreneurship and investment: business plan, proof of capital, company registration.

## How to stay organized

Creating both a physical and a digital folder (with high-quality photos or scans of each document) helps you avoid the worst-case scenario: discovering a critical document is missing only after you've already traveled. Whenever possible, also bring certified copies — some processes don't accept originals alone.

The Documents tab of your Journey in HIMMIH automatically generates the right document list for your specific case, in priority order, and lets you upload each one to get automatic feedback on whether it's correct, saving time and avoiding surprises on interview or visa submission day.
$body10$
WHERE slug = 'checklist-de-documentos-para-emigrar-antes-de-viajar';
