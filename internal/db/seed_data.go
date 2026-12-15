package db

// Static content pools. Everything here is deliberately hand-written rather
// than generated so the seeded database reads like a plausible hackathon
// instead of lorem ipsum -- the super admin screens are being reviewed by eye.

var (
	firstNames = []string{
		"Alice", "Bob", "Charlie", "Diana", "Eve", "Frank", "Grace", "Hank",
		"Ivy", "Jack", "Karen", "Leo", "Mia", "Noah", "Olivia", "Paul",
		"Quinn", "Ruby", "Sam", "Tina", "Uma", "Victor", "Wendy", "Xander",
		"Yara", "Zane", "Aria", "Blake", "Cora", "Derek",
	}
	lastNames = []string{
		"Smith", "Johnson", "Williams", "Brown", "Jones", "Garcia", "Miller",
		"Davis", "Rodriguez", "Martinez", "Hernandez", "Lopez", "Gonzalez",
		"Wilson", "Anderson", "Thomas", "Taylor", "Moore", "Jackson", "Martin",
		"Lee", "Perez", "White", "Harris", "Sanchez", "Clark", "Ramirez",
		"Lewis", "Robinson", "Walker",
	}
	universities = []string{
		"UT Dallas", "UT Austin", "Texas A&M", "Rice University", "SMU",
		"UNT", "Texas Tech", "Baylor", "UT Arlington", "University of Houston",
		"Georgia Tech", "Purdue University", "Arizona State University",
	}
	majors = []string{
		"Computer Science", "Software Engineering", "Electrical Engineering",
		"Data Science", "Mathematics", "Information Technology", "Cybersecurity",
		"Mechanical Engineering", "Physics", "Business Analytics",
	}
	// levels must stay inside the level_of_study options in application_schema
	// (migration 000006), otherwise the admin detail view renders a value the
	// select cannot represent.
	levels         = []string{"Freshman", "Sophomore", "Junior", "Senior", "Graduate", "PhD", "Other"}
	genders        = []string{"Male", "Female", "Non-binary", "Prefer not to say"}
	races          = []string{"Asian", "White", "Black or African American", "Prefer not to say", "Two or more races"}
	ethnicities    = []string{"Hispanic or Latino", "Not Hispanic or Latino", "Prefer not to say"}
	shirtSizes     = []string{"XS", "S", "M", "L", "XL", "XXL"}
	expLevels      = []string{"Beginner", "Intermediate", "Advanced", "Expert"}
	heardFrom      = []string{"Social Media", "Friend", "Professor", "Career Fair", "Website", "Email", "MLH Newsletter"}
	countries      = []string{"United States", "India", "Canada", "Mexico", "United Kingdom", "Nigeria"}
	dietaryOptions = []string{"Vegan", "Vegetarian", "Halal", "Nuts", "Fish", "Wheat", "Dairy", "Eggs", "No Beef", "No Pork"}

	accommodationPool = []string{
		"I use a wheelchair and will need step-free access to the venue.",
		"Please seat me near an outlet — my laptop battery is unreliable.",
		"I am hard of hearing; captions on the opening ceremony would help.",
		"No accommodations needed, thanks!",
	}

	// One pool per short answer so the four questions do not read identically
	// across every row -- reviewers scan these side by side.
	saq1Pool = []string{
		"I want to ship something end-to-end in a weekend instead of leaving it in a branch.",
		"My campus club keeps talking about hackathons and I finally want to see one from the inside.",
		"I have been learning backend work alone all semester and I want to build with other people.",
		"I am switching majors into CS and this feels like the fastest way to find out if I like it.",
		"Last year I watched the demos online and decided I would be on the other side of that table.",
	}
	saq2Pool = []string{
		"Two so far. The main lesson was that scoping down on Saturday morning is worth more than any framework.",
		"None yet, so everything I know about this comes from side projects and a lot of documentation.",
		"Four. I learned to write the README first — it forces the team to agree on what we are building.",
		"One, and we lost a whole night to a merge conflict. Now I branch early and rebase often.",
		"Three. The biggest one was learning to demo: a working screen beats a clever architecture.",
	}
	saq3Pool = []string{
		"How teams actually divide work when the clock is the constraint rather than the spec.",
		"I want to get past tutorials and find out what breaks when real users touch a thing I wrote.",
		"Enough of the deployment story to put something on the internet without a teammate holding my hand.",
		"How to ask for help from a mentor efficiently instead of grinding on a bug for four hours.",
		"Whether I actually enjoy building under pressure, which is hard to learn from coursework.",
	}
	saq4Pool = []string{
		"The hardware lab — I have never soldered anything and would like to change that.",
		"Sponsor office hours. I want to hear what these teams are actually building day to day.",
		"Honestly, the 2am stretch where everyone gets punchy and the ideas get better.",
		"The workshops on deployment and the closing demos.",
		"Meeting people from other schools; my program is small and a bit insular.",
	}

	travelOrigins = []string{
		"Houston, TX", "Austin, TX", "San Antonio, TX", "Lubbock, TX",
		"Oklahoma City, OK", "Baton Rouge, LA", "Phoenix, AZ", "Atlanta, GA",
		"Chicago, IL", "Monterrey, Mexico",
	}
	travelModes   = []string{"Car", "Bus", "Train", "Flight", "Other"}
	travelCosts   = []string{"45", "82.50", "120", "185.50", "240", "310.75", "420", "560", "685.25", "1250"}
	travelHasTeam = []string{"Yes", "No"}
	travelWhyPool = []string{
		"I am a first-generation student and the flight is roughly a month of my part-time pay.",
		"Driving up is affordable but the gas and one hotel night still comes out of my tuition savings.",
		"My school gives no travel funding and this is the closest major hackathon to me.",
		"I would be splitting a rental with three teammates; reimbursement is what makes it possible at all.",
		"Bus fare is manageable but I would have to skip a shift to make the trip.",
	}
	travelRSVPModes = []string{"Driving", "Flying", "Bus", "Train", "Other"}
	airlines        = []string{"Southwest", "American", "Delta", "United", "Spirit"}
	paymentMethods  = []string{"Zelle", "Venmo", "PayPal"}
	travelNotePool  = []string{
		"Landing Friday at 4pm, should make opening ceremony.",
		"Driving overnight with two teammates, we will arrive early Saturday.",
		"Please let me know if receipts need to be itemized.",
		"",
	}

	discordHandles = []string{
		"pixelfox", "nightbuild", "quietcompiler", "sudoku_dev", "greenthread",
		"latency", "forkbomb", "tabspaces", "runtime_err", "coldbrew",
	}

	reviewNotePool = []string{
		"Strong technical background, clear fit for the intermediate track.",
		"Light on experience but the short answers are genuine — worth a spot.",
		"Great short answers, obviously passionate about learning.",
		"Solid hackathon history, has shipped before.",
		"Application is thin; answers are one line each.",
		"Impressive project portfolio linked from the GitHub.",
		"Second-year, no hackathons yet, but the motivation reads real.",
		"Duplicate-sounding answers, possibly templated. Flagging for a second look.",
		"Local student, low travel burden, easy yes.",
		"Would accept if we have room after the first wave.",
	}
)

// sponsorLogos are 24x24 solid-colour PNGs, base64 encoded. Sponsor logos live
// in the logo_data column rather than object storage, so the seed has to carry
// real bytes -- these are the smallest thing that still renders as an image.
var sponsorLogos = map[string]string{
	"rose":   "iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAH0lEQVR42mN4KOtBFcQwatCoQaMGjRo0atCoQQNvEADkOd2fdbfNAgAAAABJRU5ErkJggg==",
	"violet": "iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAH0lEQVR42mOosXpLFcQwatCoQaMGjRo0atCoQQNvEAC+j67uULFlHgAAAABJRU5ErkJggg==",
	"amber":  "iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAH0lEQVR42mP4Oo+bKohh1KBRg0YNGjVo1KBRgwbeIABKQqOuS67iTQAAAABJRU5ErkJggg==",
	"slate":  "iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAH0lEQVR42mNIKemmCmIYNWjUoFGDRg0aNWjUoIE3CACIOx7uzlTgLAAAAABJRU5ErkJggg==",
	"orange": "iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAH0lEQVR42mN4FcFDFcQwatCoQaMGjRo0atCoQQNvEAAbKu+fKKAp5QAAAABJRU5ErkJggg==",
	"blue":   "iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAH0lEQVR42mNQTX5NFcQwatCoQaMGjRo0atCoQQNvEABZoULucEvZ+wAAAABJRU5ErkJggg==",
}

type seedSponsor struct {
	Name        string
	Tier        string
	Logo        string
	WebsiteURL  string
	Description string
}

// Tiers must match tierOptions in
// client/web/src/pages/admin/sponsors/components/SponsorsTable.tsx, or the
// tier badge falls back to unstyled.
var sponsorTemplate = []seedSponsor{
	{"Meridian Systems", "Title", "rose", "https://example.com/meridian", "Title sponsor. Hosting the main stage and the closing demos."},
	{"Northwind Cloud", "Platinum", "violet", "https://example.com/northwind", "Cloud credits for every team plus a deployment workshop."},
	{"Copperline Robotics", "Platinum", "violet", "https://example.com/copperline", "Hardware lab, soldering irons, and far too many servo motors."},
	{"Bright Harbor Bank", "Gold", "amber", "https://example.com/brightharbor", "Fintech track sponsor and Saturday lunch."},
	{"Auralite Audio", "Gold", "amber", "https://example.com/auralite", "Running the accessibility track and lending out capture hardware."},
	{"Kestrel Analytics", "Silver", "slate", "https://example.com/kestrel", "Data track prizes and a Sunday morning office hour."},
	{"Foxglove Design", "Silver", "slate", "https://example.com/foxglove", "Design mentorship desk, open all weekend."},
	{"Tidewater Logistics", "Bronze", "orange", "https://example.com/tidewater", "Sponsoring the Friday night snack table."},
	{"Halcyon Security", "Bronze", "orange", "https://example.com/halcyon", "Capture-the-flag side event and swag."},
	{"Juniper Labs", "Other Sponsors", "blue", "https://example.com/juniper", "Covering the Saturday midnight pizza run."},
	{"Rowan Coffee Co.", "Also Thanking", "blue", "https://example.com/rowan", "Cold brew, continuously, from Friday 6pm."},
}

type seedFAQ struct {
	Question string
	Answer   string
}

var faqTemplate = []seedFAQ{
	{"Who can apply?", "Any currently enrolled student, undergraduate or graduate, from any school. You do not need to be a computer science major."},
	{"Do I need a team?", "No. Roughly half of attendees arrive solo and form teams at the opening mixer. Teams cap at four people."},
	{"How much does it cost?", "Nothing. Admission, food, and swag are covered by our sponsors."},
	{"Is there travel reimbursement?", "Yes, on a case-by-case basis. Opt in on your application and tell us where you are travelling from; decisions go out with acceptances."},
	{"I have never been to a hackathon. Should I still apply?", "Absolutely. About a third of every cohort is first-time, and we run a beginner track with dedicated mentors."},
	{"What should I bring?", "Laptop, charger, a change of clothes, toiletries, and a student ID. A sleeping bag if you plan to nap on site."},
	{"Will there be somewhere to sleep?", "There is a designated quiet room with floor space. Bring your own sleeping bag and pillow."},
	{"What about food?", "Five catered meals across the weekend, plus snacks and coffee around the clock. Dietary restrictions are collected on the application."},
	{"Can I work on an existing project?", "No. All code must be written during the event, though you may use public libraries and pre-trained models."},
	{"How does judging work?", "Every team demos to at least three judges. Track prizes are judged separately by the sponsoring company."},
	{"What is the code of conduct?", "We follow the MLH Code of Conduct. Harassment of any kind ends your participation immediately."},
	{"I still have a question.", "Email the organizing team or find us in the event Discord — we answer faster there during the event."},
}

type seedScheduleItem struct {
	Name     string
	Location string
	Tags     []string
	// Day 0 is the first day (Saturday at the real event), 1 the second;
	// Hour and Min are Central wall-clock time.
	Day, Hour, Min int
	DurationMins   int
}

// HackUTD 2026's production schedule (November 7-8), moved onto the seeded
// event's two days so it always straddles "now".
var scheduleTemplate = []seedScheduleItem{
	{"Walk-ins", "ECSW", []string{"Optional"}, 0, 6, 0, 300},
	{"Check-in", "ECSW", []string{"Required"}, 0, 8, 0, 120},
	{"Sponsor Fair", "ECSW Atrium", []string{"Company Events"}, 0, 8, 0, 120},
	{"Teambuilding", "ECSW 1.355", []string{"Optional"}, 0, 9, 30, 45},
	{"Extended Check-in", "ECSW", []string{"Required"}, 0, 10, 0, 60},
	{"Opening Ceremony", "ATEC Auditorium", []string{"Required"}, 0, 10, 45, 75},
	{"Hacking Starts", "", []string{"Required"}, 0, 12, 0, 15},
	{"Lunch", "ECSW Courtyard", []string{"Food"}, 0, 12, 15, 75},
	{"T-Mobile Fireside Chat", "ECSW 1.315", []string{"Workshops"}, 0, 13, 30, 50},
	{"PNC Workshop", "ECSW 1.365", []string{"Workshops"}, 0, 14, 30, 45},
	{"Afterlife Mocktail Bar", "ECSW Bird's Nest", []string{"For Fun"}, 0, 15, 0, 180},
	{"Orion Humanoid Robot", "", []string{}, 0, 15, 0, 120},
	{"8090 Workshop", "ECSW 1.355", []string{"Workshops"}, 0, 15, 30, 40},
	{"NMC Workshop", "ECSW 1.365", []string{"Workshops"}, 0, 16, 20, 45},
	{"EOG Workshop", "ECSW 1.355", []string{"Workshops"}, 0, 17, 15, 45},
	{"Goldman Workshop", "ECSW 1.365", []string{"Workshops"}, 0, 18, 10, 45},
	{"CapitalOne Switch Competition", "ECSW 4.210 (The Bridge)", []string{"Company Events"}, 0, 18, 45, 60},
	{"MLH Workshop", "ECSW 1.355", []string{"Workshops"}, 0, 19, 0, 60},
	{"Dinner Presented by AT&T", "ECSW Atrium", []string{"Food"}, 0, 19, 30, 120},
	{"Influencer Panel", "ECSW 1.355", []string{"For Fun"}, 0, 20, 0, 60},
	{"HackUTD Olympics Presented by T-Mobile", "ECSW 1.315", []string{"For Fun"}, 0, 21, 30, 60},
	{"Spacetime Bot Tournament", "", []string{"Company Events"}, 0, 22, 45, 60},
	{"Initial Devpost Deadline", "", []string{"Required"}, 0, 23, 0, 15},
	{"Midnight Snack", "ECSW Atrium", []string{"Food"}, 0, 23, 30, 30},
	{"Afterlife Ramen Bar", "ECSW Bird's Nest", []string{"Food"}, 1, 0, 0, 120},
	{"Karaoke", "ECSW 1.355", []string{"For Fun"}, 1, 0, 0, 75},
	{"Coffee Cart", "ECSW Atrium", []string{"Food"}, 1, 7, 0, 180},
	{"Breakfast", "ECSW Atrium", []string{"Food"}, 1, 9, 0, 90},
	{"Canvas Painting", "ECSW Bird's Nest", []string{"For Fun"}, 1, 9, 0, 120},
	{"Puppy Petting", "ECSW", []string{"For Fun"}, 1, 9, 0, 120},
	{"Reminder: Submissions Due at 12:00", "", []string{"Required"}, 1, 11, 45, 15},
	{"Lunch", "ECSW Atrium", []string{"Food"}, 1, 12, 0, 60},
	{"Judging", "ECSW and ECSS", []string{"Required"}, 1, 13, 0, 180},
	{"Hardware Returns (not MLH)", "ECSW 1.160", []string{"Optional"}, 1, 16, 0, 60},
	{"Closing Ceremony", "ATEC Auditorium", []string{"Required"}, 1, 17, 0, 60},
	{"Hardware Returns (not MLH)", "ECSW 1.160", []string{"Optional"}, 1, 18, 0, 120},
	{"SWAG DROP!!!", "ECSW Atrium", []string{"Required"}, 1, 18, 0, 60},
}
