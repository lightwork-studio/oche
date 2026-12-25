import { checksum } from "../../checksum";
import type { Rng } from "../../rng";
import type { CountryCode } from "./types";

/**
 * Countries and invented names. First and last names are common ones, drawn apart from each other.
 * A pair that is the name of somebody known in the real sport is drawn again: `CLASHES` holds
 * those as checksums, so that the names themselves are nowhere in the game.
 *
 * No first name is both in a list of men's names and in one of women's names, not even of different
 * countries: `firstNameKind` tells from the name alone which of the two it is.
 */

export type Region = "home" | "west" | "north" | "east" | "south" | "americas" | "asia" | "pacific";

interface Country {
  readonly code: CountryCode;
  readonly name: string;
  readonly region: Region;
  /** How many of a hundred or so players come from here. */
  readonly share: number;
  readonly names: keyof typeof NAMES;
}

const list = (words: string): readonly string[] => words.split(" ");

const NAMES = {
  british: {
    men: list(
      "Alfie Archie Barney Ben Callum Carl Charlie Colin Connor Craig Dale Danny Darren Dean Dennis Derek Eddie Elliot Finley Frank Gareth Gavin Graham Harry Harvey Howard Jack Jake Jamie Jason Keith Kevin Lee Leon Lewis Liam Louis Malcolm Marcus Martin Nathan Neil Nigel Oliver Oscar Owen Patrick Pete Reece Robbie Roger Roy Russell Scott Shaun Sid Stan Stuart Terry Toby Tom Trevor Tyler Vince Warren Will",
    ),
    women: list(
      "Abigail Amanda Amber Amelia Angela Annie Audrey Becky Bethany Bridget Carol Charlotte Claire Deborah Denise Donna Eleanor Ellie Emily Emma Erica Fiona Frances Gail Gemma Georgina Gillian Hannah Harriet Hazel Heather Hilary Holly Jackie Janet Jasmine Jenny Jessica Joanne Judith Julie Karen Katie Kim Laura Leanne Linda Lorraine Lucy Lynne Mandy Maureen Melanie Michelle Molly Naomi Natalie Pauline Philippa Rachel Rosie Ruth Samantha Sheila Tracy Wendy",
    ),
    last: list(
      "Aldersey Appleby Ashdown Atwell Bagshaw Ashcombe Barraclough Beck Bickerton Heptonstall Blackwood Bramley Birtwhistle Brightwell Broadbent Blenkinsop Bracewell Butterworth Brocklebank Chadwick Clough Colby Coldwell Catterall Cawthorne Crabtree Crowther Dalton Darby Dewhurst Drayton Eastwood Elsworth Fairley Fenwick Garland Clitheroe Goodall Copplestone Greenhalgh Entwistle Fothergill Hartley Haywood Hebden Holloway Garside Horton Ingham Kendrick Kershaw Langley Lockwood Marlow Marsden Merrick Moffat Nettleton Norcross Ogden Oldfield Parkin Pemberton Pickering Potts Radcliffe Ramsden Redfern Ridley Rowbottom Sedgwick Shackleton Skelton Slater Gathercole Sugden Tattersall Thackray Thorne Tillotson Tranter Underhill Varley Wadsworth Wainwright Walden Weatherby Whitaker Whittle Hathersage Woolley Yardley",
    ),
  },
  scottish: {
    men: list(
      "Alasdair Angus Archie Blair Calum Cameron Craig Duncan Euan Fergus Fraser Gordon Graeme Greig Hamish Iain Innes Keir Kenneth Lachlan Logan Lorne Murdo Niall Ross Rory Ruaridh Struan",
    ),
    women: list(
      "Ailsa Aileen Aline Annabel Catriona Eilidh Elspeth Esme Flora Greer Innis Iona Isla Isobel Jean Kirsty Lorna Maggie Mairi Marsaili Mhairi Morag Morven Rhona Senga Sheena Shona Una",
    ),
    last: list(
      "Abercrombie Aitken Balfour Ballantyne Buchan Cairns Carmichael Cargill Dalgleish Dunbar Farquhar Galbraith Geddes Gillespie Guthrie Haddow Kinnaird Laidlaw Lockhart MacAskill MacRae McAllister McCrindle McFadyen McNab McPhail Muirhead Ogilvie Pollock Rennie Strachan Tennant Urquhart Wishart",
    ),
  },
  welsh: {
    men: list(
      "Aled Alun Bryn Carwyn Dafydd Dewi Dylan Emlyn Emyr Evan Gethin Gwilym Gwyn Hywel Idris Ieuan Iwan Llew Macsen Meredith Osian Rhodri Rhys Tomos Trystan",
    ),
    women: list(
      "Angharad Anwen Bethan Branwen Bronwen Carys Catrin Ceri Delyth Eirlys Eleri Elin Ffion Gwen Gwenllian Heledd Lowri Mair Mari Megan Menna Mererid Nerys Rhian Sian",
    ),
    last: list(
      "Beddoe Bevan Bowen Breeze Cadwallader Craddock Dyer Ellis Gethin Goronwy Griffith Gwynne Havard Howells Kendrick Llewellyn Maddock Meyrick Bebb Nash Parry Penry Powell Probert Prosser Pugh Rosser Tudor Vaughan Yorath",
    ),
  },
  irish: {
    men: list(
      "Aidan Brendan Cathal Ciaran Cillian Colm Conor Cormac Declan Dermot Diarmuid Donal Eamon Eoin Fergal Fintan Kieran Lorcan Oisin Padraig Rory Ronan Ruairi Senan Tadhg Tiernan",
    ),
    women: list(
      "Aine Aisling Aoife Bronagh Caoimhe Ciara Clodagh Deirdre Eimear Eithne Fionnuala Grainne Maeve Mairead Niamh Noreen Nuala Oonagh Orla Orlaith Roisin Saoirse Sinead Siobhan Sorcha Una",
    ),
    last: list(
      "Boyle Brennan Byrne Cassidy Coughlan Cusack Devlin Doherty Donnelly Fahy Farrelly Finnegan Fogarty Bohan Geraghty Hanrahan Heffernan Kavanagh Keane Kilbride Lafferty Loughlin Magee McArdle McGrath Mulcahy Nolan O'Dowd O'Hara Quigley Rafferty Scanlon Sheehy Tierney Tuohy",
    ),
  },
  dutch: {
    men: list(
      "Arjen Bart Bas Bram Cees Daan Dirk Erik Floris Frans Freek Geert Gijs Hans Henk Huub Jasper Jelle Jeroen Joost Joris Kees Klaas Koen Lars Luuk Maarten Marijn Mees Niels Pieter Ruben Ruud Sander Sjoerd Stijn Teun Thijs Tijmen Tom Wouter",
    ),
    women: list(
      "Anneke Annemiek Anouk Carolien Danique Eline Ellen Esther Femke Fleur Gerda Hanneke Hilde Ilse Inge Ingrid Jolanda Jolijn Karin Lieke Lisanne Loes Lotte Maaike Manon Marieke Marit Marjan Marloes Mieke Mirjam Monique Nienke Petra Rianne Roos Sanne Sietske Tineke Willemijn Yvonne",
    ),
    last: list(
      "Aalders Bakker Beukema Blokhuis Boonstra Bosman Brouwer Dekkers Dijkstra Driessen Eikelboom Engels Feenstra Gerritsen Groeneveld Haverkamp Hendriks Hofman Hoekstra Jansma Kamphuis Kloosterman Koopmans Kramer Kuipers Lammers Meijerink Mulder Nieuwenhuis Oosterhof Peeters Postma Reinders Rietveld Roelofs Schippers Schouten Smeets Steenbergen Terpstra Timmer Veldman Verbeek Vermeer Baarsma Vos Wiersma Willems Zijlstra Zuidema",
    ),
  },
  belgian: {
    men: list(
      "Arno Benoit Bert Brecht Cedric Dieter Dries Filip Geert Gilles Hendrik Jef Joren Jurgen Karel Koen Lander Lode Luc Maxime Pieter Pol Robbe Senne Stef Thibault Tibo Wannes Ward Yannick",
    ),
    women: list(
      "Amelie Ann Annick Britt Charlotte Els Evelien Fien Fleur Goedele Griet Hilde Ines Joke Jolien Katrien Kaat Leen Lien Lies Liesbeth Marijke Nathalie Nele Saskia Sofie Tine Veerle Veronique Wendy",
    ),
    last: list(
      "Aerts Baeten Bogaert Bosmans Carlier Claes Coppens Cools Daems Delvaux Desmet Dubois Goossens Hermans Lambrecht Lemmens Lenaerts Maes Mertens Michiels Neyens Pauwels Renard Segers Stevens Thijs Vandamme Verhaegen Verstraete Wouters",
    ),
  },
  german: {
    men: list(
      "Andreas Anton Bastian Benedikt Bernd Christoph Daniel Dieter Erik Fabian Felix Finn Florian Frank Hannes Heiko Holger Jan Jannik Jens Jonas Julian Kai Klaus Konrad Lars Leon Lukas Malte Marco Moritz Nils Oliver Paul Philipp Ralf Sebastian Simon Stefan Sven Tobias Torsten Uwe Volker",
    ),
    women: list(
      "Anja Anke Anna Antje Astrid Barbara Birgit Britta Carina Claudia Cornelia Daniela Doris Eva Franziska Friederike Gudrun Hanna Heike Ines Jana Johanna Julia Jutta Katharina Katrin Kerstin Lena Lisa Maren Martina Melanie Miriam Nadine Nina Petra Sabine Sandra Silke Susanne Svenja Tanja Ulrike Vera",
    ),
    last: list(
      "Achterberg Albrecht Birkenfeld Beckmann Berger Brandt Dietrich Ebert Engel Falkner Fiedler Fink Friedrich Geiger Graf Haas Hartmann Heinrich Brinkmann Dornbusch Feldkamp Grunwald Kirchner Haberland Kraus Kuhn Lang Lindner Hagedorn Kranz Nagel Neumann Pfeiffer Lichtenfeld Morgenroth Roth Sauer Scholz Schreiber Schuster Seidel Sommer Stein Thoma Vogel Niemeyer Wagner Osterkamp Winkler Pfannenstiel",
    ),
  },
  nordic: {
    men: list(
      "Aksel Anders Arvid Bjorn Emil Erik Espen Fredrik Gustav Hampus Henrik Isak Jesper Joakim Johan Kalle Karl Kasper Lasse Linus Magnus Mikkel Nils Oskar Ola Per Rasmus Rune Sigurd Simon Soren Tobias Torben Viktor",
    ),
    women: list(
      "Agnes Amalie Annika Astrid Birgitte Camilla Cecilie Ebba Elin Elsa Emilie Freja Frida Gunilla Hanne Hedda Helena Ida Ingeborg Ingrid Karin Kirsten Lene Linnea Lisbeth Maja Malin Marit Mette Signe Sigrid Solveig Stine Tuva",
    ),
    last: list(
      "Aas Ahlgren Almqvist Bergstrom Bakke Dahl Eklund Engstrom Falk Fjeld Forsberg Gundersen Hagen Halvorsen Haugen Hedlund Holm Iversen Kjeldsen Kristiansen Lindqvist Lund Lykke Moen Nordin Nygaard Ostergaard Rosenberg Sandvik Solberg Strand Sundqvist Thorsen Vestergaard Vik Winther",
    ),
  },
  finnish: {
    men: list(
      "Aki Antti Eero Esa Ilkka Jari Joonas Juha Kari Lauri Mika Niko Olli Petri Sami Tapio Teemu Tuomas Veikko Ville",
    ),
    women: list(
      "Aino Anu Eeva Elina Hanna Heidi Helmi Johanna Kaisa Katja Kirsi Marja Minna Paivi Riitta Sanna Satu Tarja Tiina Virpi",
    ),
    last: list(
      "Aaltonen Heikkinen Hiltunen Jokinen Karjalainen Koskela Laakso Lahti Lehtonen Mattila Niskanen Ojala Peltola Rantala Salmi Toivonen Turunen Virtanen",
    ),
  },
  polish: {
    men: list(
      "Adam Bartosz Dawid Filip Grzegorz Hubert Jacek Jakub Jan Kacper Kamil Lukasz Maciej Marcin Marek Mateusz Michal Pawel Piotr Rafal Szymon Tomasz Wojciech",
    ),
    women: list(
      "Agata Agnieszka Aleksandra Alicja Aneta Anna Beata Dorota Ewa Halina Iwona Joanna Justyna Karolina Katarzyna Magdalena Malgorzata Marta Monika Olga Renata Sylwia Zofia",
    ),
    last: list(
      "Adamczyk Baran Borkowski Czarnecki Dudek Gajewski Gorski Jankowski Kaczmarek Kowal Kozlowski Kubiak Lis Maj Malinowski Mazur Nowak Pawlak Piotrowski Sikora Sobczak Tomczak Urban Wilk Wojcik Zajac Bielecki",
    ),
  },
  czech: {
    men: list(
      "Adam Bohumil Dominik Filip Hynek Ivan Jakub Jan Jiri Josef Lubos Marek Martin Milan Ondrej Pavel Petr Radek Roman Stanislav Tomas Vaclav Vit Vojtech Zdenek",
    ),
    women: list(
      "Alena Aneta Barbora Blanka Dagmar Dana Eliska Eva Hana Helena Irena Ivana Jana Jitka Katerina Klara Lenka Lucie Marketa Martina Michaela Pavla Radka Tereza Zuzana",
    ),
    last: list(
      "Bartos Benes Blazek Cermak Dolezal Dvorak Fiala Holub Havel Horak Jelinek Kolar Kopecky Kralik Kucera Maly Marek Novotny Pokorny Jirasek Prochazka Ruzicka Sykora Urbanek Vesely Kubat",
    ),
  },
  balkan: {
    men: list(
      "Ante Boris Damir Davor Dino Drazen Goran Igor Ivan Ivica Josip Luka Marin Mario Mate Miro Nikola Petar Stipe Tomislav Vedran Zoran",
    ),
    women: list(
      "Ana Anita Biljana Danijela Dijana Gordana Iva Ivana Jasna Jelena Katarina Ljiljana Maja Marija Marina Mirjana Nikolina Petra Sanja Snjezana Tatjana Vesna",
    ),
    last: list(
      "Babic Barisic Bilic Blazevic Bozic Filipovic Grgic Horvat Ivancic Jukic Brajkovic Knezevic Lovric Maric Matic Novak Pavlovic Perkovic Radic Saric Tomic Vidovic Vukovic",
    ),
  },
  hungarian: {
    men: list(
      "Adam Akos Andras Attila Balazs Bence Csaba Daniel Denes Ferenc Gabor Gergo Imre Istvan Janos Laszlo Levente Mate Mihaly Peter Sandor Tamas Zoltan",
    ),
    women: list(
      "Agnes Aniko Beata Csilla Dora Edina Emese Eniko Erika Eszter Eva Ildiko Judit Kata Katalin Kinga Krisztina Monika Orsolya Reka Timea Vera Zsuzsa",
    ),
    last: list(
      "Bakos Balogh Barta Biro Bodnar Fekete Gal Hegedus Juhasz Bognar Csonka Erdelyi Galambos Hajdu Lukacs Kardos Nemeth Orban Madarasz Sarkozi Racz Simon Somogyi Somlai Varga Vass",
    ),
  },
  iberian: {
    men: list(
      "Alvaro Andres Antonio Carlos Diego Duarte Enrique Fernando Gonzalo Hugo Ignacio Javier Joao Jorge Julio Luis Manuel Marcos Miguel Nuno Pablo Paulo Rafael Ricardo Ruben Rui Sergio Tiago Vicente",
    ),
    women: list(
      "Alba Alicia Ana Beatriz Carla Carmen Carolina Catarina Cristina Dolores Elena Fernanda Gabriela Gloria Ines Isabel Joana Laura Leonor Lucia Mariana Marta Mercedes Paula Pilar Raquel Rocio Silvia Teresa",
    ),
    last: list(
      "Aguilar Almeida Barbosa Cabrera Campos Abrantes Castillo Correia Delgado Dominguez Esteves Barrientos Fuentes Gallego Herrera Figueira Leitao Lozano Marques Medina Moreno Gouveia Nunes Pacheco Pinheiro Ramos Rocha Salgado Serrano Tavares Vega Vidal",
    ),
  },
  italian: {
    men: list(
      "Alessio Andrea Antonio Davide Dario Emanuele Enzo Fabio Federico Franco Gianluca Giorgio Lorenzo Luca Marco Matteo Nicola Paolo Pietro Riccardo Sandro Simone Stefano Tommaso Vito",
    ),
    women: list(
      "Alessandra Angela Antonella Barbara Beatrice Caterina Chiara Cinzia Cristina Elena Elisa Federica Francesca Giorgia Giulia Ilaria Laura Loredana Lucia Martina Paola Roberta Silvia Stefania Valentina",
    ),
    last: list(
      "Barbieri Bellini Bianchi Caruso Colombo Conti Albanesi DeLuca Esposito Farina Belmonte Fontana Gallo Bonfanti Greco Leone Lombardi Mancini Fiorentini Martini Moretti Orlando Galimberti Ricci Rinaldi Romano Rossi Sala Santoro Serra Testa Villa",
    ),
  },
  french: {
    men: list(
      "Adrien Alain Antoine Arnaud Baptiste Benoit Clement Cyril Damien Didier Etienne Fabrice Florian Gael Guillaume Hugo Jerome Julien Laurent Loic Mathieu Nicolas Olivier Pascal Quentin Remi Romain Sebastien Sylvain Thierry Thomas Vincent Yves",
    ),
    women: list(
      "Adele Agnes Amelie Anais Audrey Aurelie Brigitte Camille Caroline Celine Chantal Clemence Corinne Delphine Elodie Emilie Florence Helene Isabelle Juliette Karine Laetitia Lucie Manon Margaux Mathilde Nathalie Oceane Sandrine Sophie Sylvie Valerie Virginie",
    ),
    last: list(
      "Barbier Bertrand Blanchard Bonnet Boucher Bourgeois Chevalier Colin Delorme Dumas Dupuis Fabre Fontaine Fournier Garnier Gauthier Girard Lacroix Lambert Leclerc Lefort Marchand Mercier Meunier Moreau Morin Noel Beaufils Picard Renaud Rousseau Roussel Vidal",
    ),
  },
  american: {
    men: list(
      "Austin Brady Brett Bryce Caleb Chad Chase Clint Cody Colton Cooper Curtis Derrick Doug Dustin Earl Ethan Garrett Grant Hank Hunter Kyle Landon Logan Lucas Mason Mitch Randy Rick Shane Todd Travis Tucker Tyler Wade Wayne Wes Wyatt Zach",
    ),
    women: list(
      "Alyssa Amy April Ashley Becky Bethany Brenda Brittany Brooke Carrie Cheryl Christy Courtney Crystal Dawn Debbie Erin Hailey Heather Jill Jodi Kathy Kayla Kelsey Kristen Lauren Lindsay Lori Megan Melissa Paige Pam Peggy Rhonda Savannah Shelby Tammy Tiffany Vicky",
    ),
    last: list(
      "Abrams Ballard Barlow Becker Boyd Brewer Calhoun Carlson Ashworth Crawford Daley Decker Dorsey Eldridge Finch Foley Garrison Gentry Haskell Holcomb Birdsong Keller Kessler Lawson Maddox McCall Merritt Mercer Nolan Olsen Pruitt Buckner Sawyer Schaefer Stanton Sutter Tate Trask Vance Whitfield Yates",
    ),
  },
  australian: {
    men: list(
      "Aaron Adam Angus Beau Blake Brad Brendan Brock Bruce Cameron Clive Corey Darcy Dylan Glen Grant Hayden Heath Jarrod Jayden Joel Kane Lachlan Luke Mick Mitchell Nate Riley Shane Steve Troy Tyson Wade Zac",
    ),
    women: list(
      "Alana Belinda Bonnie Bronte Bronwyn Cassie Chelsea Chloe Ebony Ella Gabby Georgia Hayley Imogen Jacinta Jacqui Jessie Kellie Kirrily Kylie Leah Lisa Lucinda Matilda Mia Narelle Nicole Olivia Renee Sally Sheree Skye Tahlia Tegan",
    ),
    last: list(
      "Ackland Bairstow Beaumont Bridger Burke Caddy Callaghan Carmody Colless Cutler Drummond Fairfax Farrow Flinders Gilchrist Goddard Hannaford Henley Jessop Kirby Langford Mackie Maitland McKellar Pascoe Pratt Quilty Redmond Rowley Sheridan Talbot Trembath Turnbull Waugh Wheelan Whitby",
    ),
  },
  japanese: {
    men: list(
      "Akira Daichi Daisuke Genta Haruki Hayato Hideo Hiroshi Kaito Kazuki Kenji Kenta Koji Makoto Masato Naoki Ren Ryota Satoshi Shinji Shota Sora Takumi Takuya Tatsuya Yamato Yuji Yuto",
    ),
    women: list(
      "Akiko Asuka Ayaka Chihiro Emi Fumiko Hanako Haruka Hitomi Kaori Kasumi Keiko Kumiko Mai Mayumi Megumi Miho Misaki Miyuki Naoko Natsuki Reiko Sachiko Sakura Tomoko Yoko Yui Yumi",
    ),
    last: list(
      "Aoki Fujimoto Endo Fujita Fukuda Hara Hamada Matsubara Morimoto Ikeda Inoue Ishii Kato Kimura Nishikawa Kondo Maeda Matsuda Mori Okamura Nakamura Nishimura Sugihara Okada Ota Tachibana Sasaki Shimizu Terada Ueda Tsuchiya Yoshida",
    ),
  },
  filipino: {
    men: list(
      "Alvin Andres Benjie Carlito Danilo Dominador Edgardo Emilio Ferdie Gerardo Isagani Jericho Jomar Joselito Leandro Marlon Nestor Noel Ramil Renato Rodel Rogelio Romeo Virgilio Wilfredo",
    ),
    women: list(
      "Analyn Aurora Cecilia Cherry Cristina Divina Erlinda Evelyn Gemma Glenda Jocelyn Josefina Liezel Ligaya Lorna Luzviminda Marites Marivic Maricel Mylene Rosalie Rosario Rowena Teresita Zenaida",
    ),
    last: list(
      "Aquino Bautista Bondoc Cabral Cruz Dela-Rosa Dizon Domingo Enriquez Espino Evangelista Flores Garcia Guevarra Lacson Limbaga Macaraeg Magno Manalo Mercado Natividad Ocampo Pascual Quiambao Salazar Santiago Sarmiento Tolentino Villanueva",
    ),
  },
  chinese: {
    men: list(
      "Bo Chun Dawei Feng Guang Haoran Hong Jian Jie Junjie Kai Lei Ming Ning Peng Qiang Rui Shan Tao Wei Wen Xiang Yang Yichen Yong Zhen Zihao",
    ),
    women: list(
      "Ai Biyu Fang Fen Hui Huilan Jiayi Jing Jingyi Juan Lan Lihua Lijuan Ling Mei Meiling Min Na Ting Xia Xiaoling Xiu Yan Ying Yun Yue Zhilan",
    ),
    last: list(
      "Cao Chan Chen Cheng Deng Fan Bai Gao Guo Han He Hu Huang Jiang Kwok Lam Lau Leung Liang Lin Luo Ma Pan Shen Sun Tang Tian Wang Wong Wu Xie Xu Yang Yao Cui Zheng Zhou",
    ),
  },
  indian: {
    men: list(
      "Aditya Ajay Akash Amit Anil Arjun Ashwin Deepak Gaurav Harish Karan Kiran Manish Mohan Nikhil Pranav Rahul Rajesh Ravi Rohan Sanjay Suresh Tarun Varun Vikram Vivek",
    ),
    women: list(
      "Aditi Anita Anjali Archana Asha Divya Gauri Geeta Isha Jyoti Kavita Lakshmi Lata Madhuri Meera Neha Nisha Pooja Radha Rekha Ritu Shalini Sneha Sunita Swati Uma",
    ),
    last: list(
      "Acharya Bhat Chandra Bhandari Chaudhary Dutta Deshpande Iyer Jain Joshi Gokhale Kulkarni Mehta Menon Mishra Nair Pandey Patel Pillai Rao Reddy Saxena Sethi Shah Kamath Varma",
    ),
  },
  african: {
    men: list(
      "Andre Bongani Charl Danie Dewald Francois Gerhard Heinrich Hennie Jaco Johan Kobus Lebo Lwazi Mandla Pieter Riaan Ruan Schalk Sipho Stefan Tendai Thabo Themba Tumelo Vusi Willem Zane",
    ),
    women: list(
      "Adele Amahle Annelie Anneke Annette Ayanda Bongiwe Busisiwe Chantelle Elmarie Elsabe Hester Karabo Lerato Lindiwe Liezl Marietjie Marike Nandi Nomsa Nosipho Palesa Refilwe Riana Sunette Thandi Zanele Zodwa",
    ),
    last: list(
      "Bekker Botha Coetzee Dlamini Dube Erasmus Fourie Grobler Joubert Khumalo Kruger Louw Mahlangu Marais Mokoena Moyo Naidoo Ndlovu Nel Nkosi Olivier Oosthuizen Pretorius Roux Sithole Steyn Venter Viljoen Vorster Zulu",
    ),
  },
} as const;

export const COUNTRIES: readonly Country[] = [
  { code: "ENG", name: "England", region: "home", share: 28, names: "british" },
  { code: "SCO", name: "Scotland", region: "home", share: 7, names: "scottish" },
  { code: "WAL", name: "Wales", region: "home", share: 6, names: "welsh" },
  { code: "IRL", name: "Ireland", region: "home", share: 4, names: "irish" },
  { code: "NIR", name: "Northern Ireland", region: "home", share: 4, names: "irish" },
  { code: "NED", name: "Netherlands", region: "west", share: 13, names: "dutch" },
  { code: "BEL", name: "Belgium", region: "west", share: 5, names: "belgian" },
  { code: "GER", name: "Germany", region: "west", share: 11, names: "german" },
  { code: "AUT", name: "Austria", region: "west", share: 3, names: "german" },
  { code: "SUI", name: "Switzerland", region: "west", share: 1, names: "german" },
  { code: "FRA", name: "France", region: "south", share: 1.5, names: "french" },
  { code: "ESP", name: "Spain", region: "south", share: 1.5, names: "iberian" },
  { code: "POR", name: "Portugal", region: "south", share: 1, names: "iberian" },
  { code: "ITA", name: "Italy", region: "south", share: 1, names: "italian" },
  { code: "SWE", name: "Sweden", region: "north", share: 2, names: "nordic" },
  { code: "DEN", name: "Denmark", region: "north", share: 1.5, names: "nordic" },
  { code: "NOR", name: "Norway", region: "north", share: 1, names: "nordic" },
  { code: "FIN", name: "Finland", region: "north", share: 1, names: "finnish" },
  { code: "POL", name: "Poland", region: "east", share: 3, names: "polish" },
  { code: "CZE", name: "Czechia", region: "east", share: 2, names: "czech" },
  { code: "CRO", name: "Croatia", region: "east", share: 1.5, names: "balkan" },
  { code: "HUN", name: "Hungary", region: "east", share: 1.5, names: "hungarian" },
  { code: "USA", name: "United States", region: "americas", share: 3, names: "american" },
  { code: "CAN", name: "Canada", region: "americas", share: 2, names: "american" },
  { code: "BRA", name: "Brazil", region: "americas", share: 0.7, names: "iberian" },
  { code: "JPN", name: "Japan", region: "asia", share: 1.8, names: "japanese" },
  { code: "PHI", name: "Philippines", region: "asia", share: 1.5, names: "filipino" },
  { code: "CHN", name: "China", region: "asia", share: 1, names: "chinese" },
  { code: "HKG", name: "Hong Kong", region: "asia", share: 0.7, names: "chinese" },
  { code: "IND", name: "India", region: "asia", share: 1, names: "indian" },
  { code: "AUS", name: "Australia", region: "pacific", share: 4, names: "australian" },
  { code: "NZL", name: "New Zealand", region: "pacific", share: 1.5, names: "australian" },
  { code: "RSA", name: "South Africa", region: "pacific", share: 1.3, names: "african" },
];

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

/** A country by its code. Throws for one the world doesn't have. */
export function countryOf(code: CountryCode): Country {
  const country = BY_CODE.get(code);
  if (country === undefined) throw new RangeError(`no country ${code}`);
  return country;
}

const NICKNAMES = list(
  "Anvil Badger Banker Barge Beacon Bishop Blacksmith Bookkeeper Bulldozer Butcher Cannonball Carpenter Chalk Chimney Clock Cobbler Comet Cooper Crane Crow Dentist Diplomat Doorbell Driller Engine Farmer Ferry Foghorn Fox Furnace Gardener Gatekeeper Glacier Grocer Harbour Hedgehog Heron Joiner Judge Kettle Ladder Lantern Librarian Lighthouse Locksmith Lorry Magpie Mason Metronome Miller Miner Moose Needle Orchard Otter Owl Pendulum Piston Plumber Postbox Professor Quarry Raven Roofer Saddler Sailor Scarecrow Sexton Shepherd Signpost Snowplough Spanner Stork Surgeon Tailor Teapot Tiler Tinker Tower Tractor Undertaker Usher Vicar Walrus Wardrobe Watchmaker Weaver Whistle",
);

const ADJECTIVES = list(
  "Careful Early Flying Grumpy Honest Iron Late Little Midnight Northern Old Patient Polite Quiet Reluctant Sunday Velvet Village",
);

/**
 * Checksums of the lower-case full names of people known in the real sport, and of a few who are
 * famous for something else.
 * One is added with `node -e` and `checksum` from `src/core/checksum.ts`, never as a name.
 */
export const CLASHES: ReadonlySet<string> = new Set(
  "0025cc36 002b8622 00b58fd3 0165bd9e 01cbb7ad 01e0e275 0209ac90 02933244 02b37c27 03c8ab28 041c82c4 044ad20c 04888818 04b664fe 05723957 0698dda2 06a75af7 0778bcf1 07a75e3a 07bcdfed 07cb247b 086cae6a 08904c33 08bfa104 08d4c7af 096b4fda 09a9ae6f 0ac1e586 0af139f9 0b6c2181 0bbcb889 0c8a3146 0cbc95b7 0cc9d209 0da2c164 0dc618f2 0dd441de 0e2ff2ff 0e5d1f13 0ed13d01 0ee62bb6 0f0dab7a 0f165528 0fc2c81c 0fc64a26 0fdb3ba5 100158ec 103a2403 114ace05 118e50c3 11f736d8 12090223 1271c735 12e2a669 1341587a 13702403 13aaa3f5 14d30549 166dd741 16924312 171068e8 1734b181 17fc2f62 18716029 18b33505 18e7cb94 1906efe8 1a794bcd 1ab5d8a0 1b0f5e13 1b7f8012 1bb51138 1bbbddb6 1c8b2dda 1d7eb67d 1e5dbdd4 1ea12c47 1edabe74 1f3b3ccf 1f6114df 1f662432 1fa2e168 1ffd14f9 2001187a 20da1ecc 20f4e09b 2119d51a 2159e5cc 21c020e9 21ee8d8d 21f455b2 224c2d30 23ab3ac6 23c8701e 24645e5b 247b4a14 24945542 24ff8a95 2510576a 25c20bd0 261ca627 2658541d 268f4940 2693b5ee 26a1eac9 26f1d942 281b9850 28ee5733 2903a3a2 2979f91e 2a060849 2a3ca6cc 2a9752ae 2aaca2c7 2b54d550 2bd75405 2bd7aec0 2c06af11 2c5270d4 2c7cc84b 2f9a3666 30a77979 30d12b98 30d1f5de 30ff9188 311357ac 3135da4a 3143be21 31c58715 31fb763d 32347cb1 324ef3ae 32c6a638 32d84c91 330147c8 341c6da6 348afd57 34a0a055 34c61018 34fce6f6 35020091 3590f3aa 35cb3cec 365a21f6 36cccc5f 36e64248 376fa657 37c5a66a 388f2471 38afc8cf 38dcc146 3969e919 3a88a2e2 3a92d388 3ac0ba0d 3aca6755 3b902a7e 3b97e687 3bc1fff4 3c06d160 3c24b7b1 3c63214f 3c844442 3ce566f4 3cea9e30 3dac38ff 3e78f5a1 3e8f99bd 3eabec7f 3ec4c624 3f1017c6 3fa3756b 400f4263 40349a3e 40b7f279 40cc0ef8 4145e710 422a0dce 424e3747 42e04c9a 42e57446 4331e634 433ff262 43a647eb 43adcf9d 43fa13dd 4483e924 44cbb466 45404221 46311c5b 47234dc5 47416858 484757a4 48d427a1 49154835 495842fb 497afe0d 4a08ed8b 4a4b8178 4bba3cda 4bc32a30 4bec1725 4c2cfcdc 4ca811fc 4d4816ef 4d71d0a4 4dca6415 4de79a62 4e06e2d1 4e21f830 4e465c00 4eb3de13 4f31410b 4f324574 4fe97610 501b4f73 50597492 505c7875 509a4644 5187893a 526333d7 5269cb63 532e77a8 535a4cae 53d8d925 54b49b23 55253a0b 56340c12 56c6dbf8 56e66305 5764a7a5 58364048 58658064 592d4164 5940f29d 59807054 59886c82 59f37990 5a2f0475 5a7efc3e 5aa47bd9 5ac2edad 5ae0d8ae 5b227743 5b8f7e84 5bbbb2d2 5c46030e 5d1a0e09 5d51db28 5de02685 5e114b4c 5e2777c5 5e8e7f0a 5f8c8967 6078588c 6092d44b 617f8179 61d2f51f 621d19d5 623bf24e 6272b15b 6276e7fa 62b7c2a0 62c69e4b 62f33e85 633bdde9 63cbc197 63daa589 63e577d0 63fb01bc 6406bd8a 65660d10 65955b66 65f4ec4a 65f6128d 66046842 669a2b28 66f01824 6752fb31 676065ca 67a43609 67ae1020 6898196a 693bf17b 694486f4 69475ca2 6a2d5b08 6a4c03f3 6a95bd94 6aefc06d 6b742eb9 6b8a828a 6bcf269f 6bdb1e6b 6c9a42cb 6d0c63f1 6d5113d0 6e2aaaaf 6e713248 6f388502 6f7ed53d 700e8847 7188f547 71f1d39d 721f3791 7338cd0c 7341646f 73a243b3 75657012 764c7591 777fa3ed 77a001f0 782e52c1 78abb8f6 78f7900a 78f7bc00 79325475 797829a9 79fe3a6b 7a0a3c2c 7af64964 7b6d8ea1 7beeebd5 7c1a522a 7c57213e 7d1c90ff 7d276374 7d4c0fce 7d5d12f6 7e24dd81 7e6c75d7 7e9a700c 7ec9aa4c 7f06c9b2 7f06e1d1 7f07d0a8 7fe58195 7ffddd43 802936bc 8098ed54 80ad8de0 811f847a 81c00683 82d567c9 83566af1 835d5ac1 83602914 83e63fac 83ef6351 84207610 843120d5 8477720e 84f2391c 854d2420 8646987f 86575c36 8659d262 86aa41e3 86d65ee2 8759a94e 875b863f 8787ed29 87c200ee 87d21870 87fd078f 884aef7e 88b0e0df 88fa0a79 89aa7910 89ec4539 8a04eb23 8a68d672 8a752013 8a9a4225 8adf5251 8b828ffe 8bd685ce 8c5040a2 8c598081 8c62453c 8c876dc4 8cd43790 8cd7b375 8d050dcc 8e28edb7 8f8347d3 8fc967cd 8fed004a 901aef16 903fabfc 92bef7df 92e9f384 930c6fee 932475ca 93544721 93561ea5 943d6057 944dbbc4 94994e95 94f5ef60 95b08213 95b52a89 96c3336b 96f1d5b2 9727e7d7 9751a5d8 975cd3df 977fccb2 9788a18f 978d2918 97f3978a 9859d120 98ccfb59 98e9b87d 98effc72 993fd0d1 996a14e0 99ab894b 99b3f16b 99d21143 9a633bb6 9a6841a5 9aa8d57d 9afca150 9b5f3f67 9b645429 9b963b62 9b96c59b 9c4c2669 9c56fe55 9ca5d4ad 9d08586b 9d32f6e7 9d62759e 9d6d1b8c 9d79c497 9e492b61 9e91ae86 9f218142 9f86aa52 9fce6f18 9ff1208b a0151f8f a0f14278 a1a2e558 a216dda0 a34d4807 a4fad92f a6141d07 a658c2d2 a6722bab a6ef8cf4 a7ae5d2e a812fa87 a84f19bd a880942b a92e1d63 a9501a90 a96fa364 a9f3cd26 aa0eacf0 aa76d04e aaa52251 aaafeee4 ac693ec4 acc0745c ad8f3df1 ae30aa37 ae928e7c aeacab1d af53c40f af5cee79 afa0fa25 afd2bac0 afdc6c47 b0340357 b03710b9 b0c93eaa b19efaa1 b1edd65e b2a78c38 b2f5c133 b33c5734 b3765262 b3a89dcf b3b5bd70 b3ce8070 b4163d6a b493341e b4d3accc b4ddfd18 b52edfda b6bd57f2 b7a37929 b7a84b67 b80af663 b83833c8 b83a5535 b9962a27 b9a63aa7 b9bae719 ba65adb6 ba76982d ba7a7b1d baa5f3c2 badd0b64 bb774cdd bc70ffee bd24c8c2 bd3a9c37 be0d3106 be1c483f be61eaab bf194a08 bf730c35 bf78144e bfe31006 c07c6aeb c0d6ee4b c118b0c9 c11ba661 c12bfb42 c216198d c305fc6c c309c885 c3a400b9 c4ff4d78 c556fa09 c589fc00 c5910617 c6118985 c64a40f3 c65278b3 c662c9fe c69aaaf9 c6b71211 c6b920c6 c6c4dcd8 c70ef75e c71855b1 c7333e2c c76adcb3 c819eeee c857d3c1 c859143d c876fc12 c8789a61 c8c25166 c8ce3b62 c937da58 caae4a86 cada9748 cb0f6255 cb575780 cb86f730 cbd8c5e3 cca24a2e cca31eca ccc1701f ccfb3b45 cd46b3c5 cd70d8f0 cdb7293c cdc3c516 cdf92bf9 ce99071c cf1799e8 cf5abaca cf809553 cf9e3e8d cfd3387b cff0c9e0 d0b9f1bb d0f4e260 d1474d88 d14dd4cb d187545b d1ee2b55 d27f6d6f d29d7465 d2da854c d3259854 d32a68f0 d363d1ad d41e06db d435138b d4acf90e d4f5052c d5f49c69 d62d07a6 d705da91 d77bf532 d797e20e d81b030e d89ae2fb d93445c4 d935f2fa db293876 db4d43a6 db55e539 db7f758a db92d7b7 dbee2e28 dc168313 dcb0a318 dd072f61 dde980d7 ddfaf884 de1a781d df45373b df4fd9c5 df555ed3 df8f1b19 df8fdb6f e01cce9d e0327d69 e0a84f52 e0d78b03 e112996c e1425fd9 e16e09a1 e17ba75f e18a3446 e1bf5cdd e1f8e7d3 e21833e0 e24dbbb0 e26dc2a2 e2a87fdd e3318a33 e3631d90 e392d04d e45dc68d e4c92555 e4d53488 e5380e1c e63505e5 e67e86a5 e6a07fd2 e6c0319b e75c88ff e76aae3b e7e55be9 e87633e4 e8ff1d76 e919508c e9f1ea8d e9fb0b66 ea22122c ea3297dc ea39a9fd eb293142 eb309a53 eb8a007d ec39693a ec7e48ca ed7ca3f9 ede37f1e edf1ae1d ee3d0818 ee546afb ee7bffc7 ef03f2fc ef8cab8e efb02225 efd0de76 efd1f9df efe5e937 f021df47 f15f557f f1ba091b f232a5f8 f28603ff f2ae71e6 f2b64522 f3432bbd f3eb395d f43776cd f494c2d0 f4f57b0c f525565c f5e888e5 f6308b4c f6555968 f6c5b5b9 f7236bce f756d03f f771088c f7e9d889 f83d26f9 f886cc8e f8e19a45 f9af5801 fac190d3 fb038d24 fb4b9f10 fbc2ad1f fbfbf94e fc6406d6 fcee6e30 fd74fc90 fda4bce7 fdf6dd0b fe159a29 fe47de14 fea04bcc ff29e748 ff9ac50d fff91c40".split(
    " ",
  ),
);

export function isClash(first: string, last: string): boolean {
  return CLASHES.has(checksum(`${first} ${last}`.toLowerCase()));
}

export type FirstNameKind = "man" | "woman";

const KINDS: ReadonlyMap<string, FirstNameKind> = new Map(
  Object.values(NAMES).flatMap(({ men, women }) => [
    ...men.map((name) => [name, "man"] as const),
    ...women.map((name) => [name, "woman"] as const),
  ]),
);

/** Whether a first name is a man's or a woman's. Null for one that isn't in the lists. */
export function firstNameKind(first: string): FirstNameKind | null {
  return KINDS.get(first) ?? null;
}

const pick = <T>(items: readonly T[], rng: Rng): T => items[rng.int(0, items.length - 1)] as T;

const SHARES = COUNTRIES.reduce((sum, c) => sum + c.share, 0);

export function drawCountry(rng: Rng): CountryCode {
  let left = rng.next() * SHARES;
  for (const country of COUNTRIES) {
    left -= country.share;
    if (left < 0) return country.code;
  }
  return "ENG";
}

/** A man's full name of a country that `taken` (first and last, with a space) doesn't have yet. */
export function drawName(
  code: CountryCode,
  taken: ReadonlySet<string>,
  rng: Rng,
  clash: (first: string, last: string) => boolean = isClash,
): { readonly first: string; readonly last: string } {
  const names = NAMES[countryOf(code).names];
  for (let tries = 0; tries < 1000; tries++) {
    const first = pick(names.men, rng);
    const last = pick(names.last, rng);
    if (!taken.has(`${first} ${last}`) && !clash(first, last)) return { first, last };
  }
  throw new Error(`no name left for ${code}`);
}

/** A woman's first name for a last name, so that `taken` doesn't have the two. Null if none is left. */
export function drawWomansName(
  code: CountryCode,
  last: string,
  taken: ReadonlySet<string>,
  rng: Rng,
  clash: (first: string, last: string) => boolean = isClash,
): string | null {
  const free = NAMES[countryOf(code).names].women.filter(
    (first) => !taken.has(`${first} ${last}`) && !clash(first, last),
  );
  return free.length === 0 ? null : pick(free, rng);
}

/** A nickname nobody in `taken` has, or "" when a few tries find none. */
export function drawNickname(taken: ReadonlySet<string>, rng: Rng): string {
  for (let tries = 0; tries < 12; tries++) {
    const noun = pick(NICKNAMES, rng);
    const name = tries < 2 ? `The ${noun}` : `The ${pick(ADJECTIVES, rng)} ${noun}`;
    if (!taken.has(name)) return name;
  }
  return "";
}
