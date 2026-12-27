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
  "000b71b2 001632ad 00255525 0025cc36 002b8622 0032f24c 0055f666 006dd5b1 00b58fd3 00b87f67 00bcfb8a 00cb9780 010698f9 0160cf84 0165bd9e 01cbb7ad 01e0e275 0209ac90 021f4327 023d583b 0252fb8f 02625416 027a2753 02933244 02b37c27 02d9386d 03039f5c 03214988 0363cdae 036530e5 03a9f35e 03c8ab28 03cb67bf 03ef1c57 04190aa1 041c82c4 0423f64c 0436dcd7 044ad20c 045f93d3 046cd7bb 047ece29 0481f57f 04888818 04b0c056 04b664fe 04f4e901 0534772b 05723957 0581f823 059d19b1 05ae37d8 05ce6ddd 05f15f20 06318edb 068aed2a 0698dda2 06a75af7 06b6ad01 06b944d0 0701135a 0757c74c 0778bcf1 07a6a8c6 07a6a9ed 07a75e3a 07bcdfed 07cb247b 07d9f39b 07eacbb8 08142539 086cae6a 08904c33 08a9755b 08ac3e75 08bfa104 08d4c7af 09174902 09231141 093cdd5b 093d4d44 09461ebe 096b4fda 096bc538 09a9ae6f 09e9d8a3 0a4e3012 0aa01955 0ab63008 0ac1e586 0acc920b 0af139f9 0b48177f 0b48f207 0b5fce67 0b6c2181 0b7cf74a 0b880e9e 0b926e55 0bbcb889 0bf5d74f 0c0833f0 0c8a3146 0c967a21 0c9c25bf 0cab0ab9 0cbc95b7 0cc9d209 0cd325a5 0cedfcb5 0d73220a 0d738814 0d7b87fc 0d88a1e2 0da2c164 0dc618f2 0dd441de 0dd650d3 0e2ff2ff 0e5d1f13 0ece2272 0ed13d01 0ed2535a 0ed37cb8 0ee62bb6 0f0dab7a 0f165528 0f520a9c 0f885385 0f9f1aae 0fc2c81c 0fc64a26 0fdb3ba5 0ff1d7b9 100158ec 103a2403 1041f4e0 1092e0ed 10f6382a 1126ecbb 114ace05 11548713 11859658 118e50c3 119883a1 119b9186 11ad4813 11edc2b0 11f736d8 12090223 12442eb5 125dafd1 12675418 1271c735 1284630e 12b917fb 12bf1dbb 12e2a669 1336e415 1341587a 1347bbb2 1355e377 13702403 13aaa3f5 14051ffe 14d30549 14f4b51e 153eb1c9 153edc12 15413d86 1563a6f1 15e6ec20 15e9e333 15ed71a3 1613b883 161c54b2 1627c350 162824be 166dd741 16924312 16b81641 171068e8 1734b181 177a39d2 17cf3188 17d70f78 17ec6c11 17fc2f62 18716029 189fb01b 18b33505 18e7cb94 19033a6a 1906efe8 192c6d60 193d00dd 19409ee7 19641665 198cf5bf 1a43ca64 1a549090 1a794bcd 1ab5d8a0 1af99e0d 1b048103 1b0f5e13 1b5484e9 1b7f8012 1b89c23f 1bb51138 1bbbddb6 1bd9d002 1be0bdd7 1c737fa5 1c8b2dda 1ca2620a 1d76b466 1d7a2b2c 1d7eb67d 1da3f8da 1df4ae79 1e22c671 1e2df9de 1e4c1bd9 1e5dbdd4 1e66f055 1e8bf688 1e947fe7 1ea12c47 1ea5a2d1 1ec7fd70 1edabe74 1f16034f 1f280a3d 1f2d0c44 1f2f88ab 1f3b3ccf 1f6114df 1f662432 1f7c850d 1fa2e168 1faa096b 1fc2338d 1fc2f65f 1fded80f 1fe6dec8 1ffd14f9 2001187a 204224dd 2081b88e 20ae4381 20c2212b 20c385d8 20da1ecc 20f4e09b 210f1a53 2119d51a 2159e5cc 21b5ed64 21c020e9 21ecf703 21ee8d8d 21f455b2 22309a8a 22362dd0 224c2d30 22594e37 2260c281 228f8feb 2302cd37 230c6aed 23180703 23624bd1 237e032d 23ab3ac6 23c7f2a6 23c8701e 241d7ddc 242a9084 24645e5b 247b4a14 24945542 24981850 24c39759 24d408d0 24ff8a95 2510576a 2533b00d 25349325 254c7232 256ddf77 25782174 25c20bd0 25c618d1 25ced315 261ca627 265142fb 2658541d 268f4940 2693b5ee 269aa753 269ef643 26a1eac9 26b9134a 26e321be 26f1d942 2740a604 2743004c 27ac6c27 27ec88b3 27f26fe6 281b9850 288127f9 28e4a8e3 28ee5733 28f24460 2903a3a2 290968df 291a5635 29294bd5 295cf3e2 29745621 2979f91e 29a30cde 29ad9cef 29e1694b 2a060849 2a3ca6cc 2a4a853d 2a7c0835 2a9752ae 2aaca2c7 2b54d550 2b62047b 2b790165 2bb2d9c2 2bd75405 2bd7aec0 2c06af11 2c5270d4 2c541065 2c5a2d30 2c7cc84b 2c860c2b 2c919796 2d270b38 2d5481e9 2d5ceec2 2dd5724e 2de55425 2e10e3a0 2e1bed45 2e2bf517 2e3ee714 2e452ff2 2eb690ac 2edeb08b 2f0ec5e7 2f23d99e 2f2d9d64 2f35f2fe 2f4f7098 2f87929a 2f92bb02 2f977149 2f9a3666 2fdca499 3010aae2 30210d75 3065cc95 307bef63 307d0fec 30a00cbc 30a306cd 30a77979 30d12b98 30d1f5de 30e1bd87 30ff9188 311357ac 311d8f01 3135da4a 3143be21 3150f464 315125aa 317c3b79 31c58715 31c872e4 31fb763d 3223782d 32347cb1 324ef3ae 325db340 327dd934 329f3b00 32b6602a 32c6a638 32d84c91 330147c8 3318552d 332ddef9 3349d678 3391ece8 341c6da6 347606ed 348afd57 3495e440 34a0a055 34ad88b3 34c61018 34d25dfc 34f12c25 34f997d1 34fce6f6 34fdf99c 35020091 351563d2 3590f3aa 3592d74a 359a44fa 35cb3cec 35eb1183 365a21f6 3681dcbe 36c350e6 36cccc5f 36dcdaf3 36e64248 36ed8233 375df4fe 3767693d 376fa657 37acb2dd 37c0def0 37c5a66a 380cdb08 38382218 388f2471 38afc8cf 38b1ff88 38dcc146 38e826a6 3907cee7 39211688 39691413 3969e919 3993e7e2 399dcccb 39e68f46 3a1c0596 3a3e5a82 3a88a2e2 3a92d388 3ac0ba0d 3aca6755 3ad81bc6 3b902a7e 3b97e687 3bb626ef 3bbc793f 3bc1fff4 3bee3d15 3c06d160 3c192c37 3c24b7b1 3c29d3c0 3c63214f 3c844442 3cd5df7e 3ce566f4 3cea9e30 3d7ff019 3dac38ff 3dd6df9a 3e12f5ed 3e15e453 3e5fef0c 3e6c5340 3e78f5a1 3e88f34f 3e8f99bd 3eabec7f 3ebd7e94 3ec4c624 3f1017c6 3f37fc04 3f42a321 3f72570a 3f913434 3fa3756b 3fe51d95 400ef29e 400f4263 40349a3e 406c3526 40b201bc 40b7f279 40cc0ef8 40da9fde 40f25ab9 40f54ee5 4145e710 4157a4ee 41769216 421a8c9c 422a0dce 423d6ea9 42493294 424e3747 42754cb2 429ad4d0 42a1b0cd 42e04c9a 42e57446 431120cd 4331e634 433ff262 43a647eb 43adcf9d 43c751da 43fa13dd 440904c0 44294eb4 44371173 443f1803 446a2608 4483e924 44ab11a9 44b45dbf 44cbb466 44e9a630 44f9bab3 4523e668 45262ee2 45404221 459803e5 45a4f148 45b0db21 45b53d5b 460fa424 46311c5b 46333490 468f93ba 46e61749 47102e8a 47234dc5 4729eb1e 47357807 473f0f56 47416858 47885ac3 484757a4 48d427a1 49154835 492c7c21 49477267 495842fb 496e70cb 4970afe7 497afe0d 499bac1d 49d01073 4a08ed8b 4a4b8178 4aad647d 4ae83e6f 4aeb06b1 4af8e369 4b102358 4b2185d9 4b9005d9 4b979899 4bba3cda 4bc32a30 4bc9c550 4be46a6b 4be704f5 4bec1725 4c2cfcdc 4c39b8ce 4c813fa2 4c8e9bcf 4ca811fc 4cadb4c2 4cf008b7 4d0af71f 4d140740 4d4816ef 4d71d0a4 4d8037c8 4dca6415 4dccbf87 4dd7f789 4de53d73 4de79a62 4e06e2d1 4e12f64b 4e21f830 4e2abd4e 4e34f3de 4e465c00 4e6c7c65 4eb3de13 4f0ad076 4f0c1e32 4f31410b 4f324574 4f53471a 4f7e1c1b 4f81d43b 4fe97610 4fef4f17 4fef5401 501b4f73 50597492 505c7875 509a4644 50a7da5e 50ba712f 5149a6e3 5187893a 51a593bd 51e8605e 524f0508 52623b4e 526333d7 52685440 5269cb63 5270fc21 52cf6bf2 530f0e31 532e77a8 534e7a3f 535a4cae 53cc21aa 53d8d925 53f46a4d 54018356 549cc67b 549e3fb3 54b49b23 54bd18aa 54bf6b59 54d86fa7 54eebf3b 5512fc28 551e53af 55253a0b 55303538 5567dd26 55dde504 55eabb99 56043aca 561a0708 56340c12 563af5ff 565e26d4 567d4000 567d5a11 56944aec 56c6dbf8 56e66305 5716af61 5764a7a5 57f3c246 58364048 583756d6 58657969 58658064 58846b27 588aac9d 5894f34e 58b1d0c6 592d4164 5940f29d 59807054 59886c82 598cee35 59dc0690 59f37990 5a03fa6f 5a0ad78e 5a0c5400 5a2f0475 5a7efc3e 5aa43ab9 5aa47bd9 5ab3e2c9 5ac2edad 5acfb418 5ae0d8ae 5aecb1f0 5b09fff2 5b0b930e 5b136f76 5b227743 5b44d261 5b826454 5b842dc2 5b8498e6 5b8f7e84 5bbbb2d2 5c46030e 5d1a0e09 5d51db28 5de02685 5e114b4c 5e1d8724 5e2777c5 5e326bcc 5e64db0c 5e65e530 5e8e7f0a 5ee952bf 5ef1a0aa 5f19a166 5f857a30 5f8c8967 5fc0312b 600b5b90 602ae0f3 603b39de 605258e6 60706016 6078588c 6092c431 6092d44b 60c15e46 61000597 6119b931 617f8179 61d1dfde 61d2f51f 621d19d5 623bf24e 6247005c 62520b85 6272b15b 6276e7fa 62b6b383 62b7c2a0 62c69e4b 62e18a75 62f33e85 6300306b 633bdde9 63788316 639069f7 6390a5e3 6399464d 63ab7097 63b7b553 63cbc197 63daa589 63dd9843 63e577d0 63fb01bc 6406bd8a 643189a1 644ff4bb 64758ad5 64b6bb02 64ce8182 64d49ce8 64e30849 6503b1c3 65145d9d 652cf539 655bc2b5 65660d10 65955b66 659f1176 65eaf475 65f4ec4a 65f6128d 66046842 6605794d 669a2b28 66b85424 66f01824 66f0302e 672e245d 67448c42 6752fb31 676065ca 677d4a54 67a43609 67ae1020 67c957b9 685820ad 68886f5a 688d5e66 6898196a 68cb06b0 691106ad 691808c4 693bf17b 694486f4 69475ca2 6989b2d8 698e5ccd 699d0b4a 6a2d5b08 6a4c03f3 6a7352e7 6a73874c 6a95bd94 6ab035f0 6abfc0c5 6ac31ed1 6aefc06d 6b48f0dd 6b5475a8 6b742eb9 6b7fb617 6b8a828a 6bcf269f 6bdb1e6b 6bec9a23 6c2bb14f 6c8ae634 6c9a42cb 6cfa452c 6d028ea3 6d0c63f1 6d3aff3b 6d5113d0 6d6f24e3 6d78acda 6d9a9ca4 6e2aaaaf 6e6d55a1 6e713248 6e82cd08 6e8ad2c8 6f1d29ff 6f388502 6f592208 6f7ed53d 6f81516f 6f82bac8 6faa6065 6fc7b4c0 6fef8bc5 700e8847 700f1afe 70bacfa4 70c238e9 7103e2e8 7188f547 718b1b2e 71a346ae 71cb2206 71f1d39d 721f3791 72348835 729e036b 72bae4db 72cd1e19 72d66831 7311805d 73210fd4 7338cd0c 7341646f 737965c4 73a243b3 73a6723c 73f9ba9f 742a1826 74600698 74f967d3 7502e25d 751dac78 7523c319 752c618f 75657012 75a05e63 75aa6957 760178ee 764c7591 765fa2e6 769352ca 769c225f 76c677ad 76ce9002 771293a5 7729db2b 77344c37 775d9da6 777008e1 777fa3ed 77a001f0 77b04a15 77f449fc 78068faf 782e52c1 78abb8f6 78f7900a 78f7bc00 79325475 7940f39b 79424d42 794cfd10 79672750 796c25ae 796fd198 797829a9 79a23036 79ee32e6 79f3fa12 79fe3a6b 7a0a3c2c 7a2bd008 7a4f82df 7a640c34 7a652f72 7a7c4f37 7abde0a3 7af64964 7b221281 7b6c5f1b 7b6d8ea1 7b88badb 7bbb5809 7beeebd5 7c1a522a 7c460648 7c57213e 7c970bd8 7ca71142 7d17be87 7d1c90ff 7d276374 7d2c42c7 7d4c0fce 7d5d12f6 7d73dd6a 7dbffb98 7dce9636 7df370af 7e24dd81 7e6c75d7 7e724624 7e9a700c 7e9da810 7ec9aa4c 7f068e07 7f06c9b2 7f06e1d1 7f07d0a8 7f1802bf 7f301064 7f4b803c 7f86757d 7fc1a884 7fe58195 7ff291be 7ffddd43 8017149c 802936bc 802c2f99 804a8d77 8060a4a5 8098ed54 80ab3a1a 80ad8de0 80b1776c 80b1f8f7 80b6e11f 80ef8eea 810a8c26 811ae52a 811f847a 8170652e 81c00683 82169abf 8221da67 826f3f53 828eacdf 82a49d2a 82ae6619 82d567c9 82e07194 82f891f5 831424f1 83566af1 835d5ac1 835f34b0 83602914 83e63fac 83ef6351 840f6dc3 841f71f2 84207610 843120d5 844e4fcb 8477720e 8483b2ab 84be9cbf 84dd6285 84def31f 84f2391c 854d2420 85862f8c 861b40af 8646987f 86473389 86575c36 8659d262 86871d49 86aa41e3 86d65ee2 87417ef9 8759a94e 875b863f 87840111 8787ed29 87a89aaf 87c200ee 87d21870 87dc3fff 87fd078f 882ec43a 8832812f 884aef7e 8894b30c 88b0e0df 88b1268a 88e78a42 88fa0a79 895afcdc 8964df4b 898145a5 89aa7910 89cb40b2 89ec4539 8a04eb23 8a14ec79 8a526216 8a68d672 8a752013 8a9a4225 8ac2a360 8adf5251 8af31294 8b2c7ae9 8b31cd7a 8b4e8974 8b51a5c6 8b828ffe 8bb28bbe 8bd685ce 8bf305f8 8c3a8939 8c5040a2 8c598081 8c5ddad2 8c60e980 8c62453c 8c7a61ba 8c876dc4 8cbba7e6 8cd43790 8cd7b375 8cefebd7 8d050dcc 8d29bcd2 8d504802 8d5a277b 8d9f27f5 8e28edb7 8e630aa2 8e77a4c0 8eb53ec7 8eb71779 8ef42f8c 8efeb74c 8f440205 8f8347d3 8f8404ea 8f9cc2e0 8fc6da4c 8fc967cd 8fd0662d 8fdc2b75 8fdfb183 8fec4248 8fed004a 901aef16 9023cb6d 903fabfc 909b49e8 90bf6e0d 90cbdd02 912b9e99 91503138 916d2880 91a9d8c0 91be0d2d 91c0f5cb 91dd33e4 9240082c 924a4451 92a682a4 92bef7df 92e9f384 930c6fee 93236999 932475ca 93538919 93544721 93561ea5 939b21e2 943d6057 944dbbc4 94791837 94994e95 94bf0b03 94d43769 94e3bb99 94f5ef60 95863469 95a1c092 95ab4215 95b08213 95b52a89 95fed353 96261852 96570536 96608b85 96824ec8 96c3336b 96f1d5b2 9726215a 9727e7d7 972b5fa7 9751a5d8 975cd3df 977fccb2 9788a18f 978d2918 97f3978a 9806e155 9830d202 9846d299 9859d120 986a7bce 989eae7f 98c165fe 98ccfb59 98dffa73 98e404ee 98e9b87d 98effc72 98fff986 993fd0d1 9940cd8e 996a14e0 99973b8b 99ab894b 99b3f16b 99be30b9 99cebdb5 99d21143 9a633bb6 9a6841a5 9a7ce6ed 9a8dccee 9a94aa26 9a9eb331 9aa637cf 9aa8d57d 9ab33ed1 9ad16e23 9afca150 9b5f3f67 9b645429 9b6b91de 9b963b62 9b96c59b 9b9a3a17 9bebcbf7 9c008c17 9c184499 9c439a57 9c4c2669 9c56fe55 9c64d447 9ca5d4ad 9d08586b 9d32f6e7 9d489d75 9d4d30b7 9d62759e 9d6d1b8c 9d79c497 9d8cee19 9dedc312 9e05dda3 9e07567c 9e492b61 9e5393b3 9e91ae86 9f218142 9f3ee4af 9f517e4b 9f712540 9f7860c6 9f7ee9ed 9f86aa52 9fce6f18 9ff1208b a0151f8f a03e5f6e a04d5656 a06b4e4f a06fdb1a a0f14278 a12e5470 a13730c5 a158060c a167df29 a1a2e558 a1be9a87 a1c50ba6 a203f724 a216dda0 a25dbcd0 a2602ce8 a2693903 a2b9d00c a2e99923 a3262bb0 a3479880 a34d4807 a373e717 a3990f69 a3c6dd39 a3e54a14 a4064ee3 a408ce3f a40ddb76 a4128168 a43c4e0a a4465c54 a460654c a479094b a4ed1c4f a4fad92f a51026a2 a51a1593 a562870b a59425d4 a5a45774 a5baa9ef a6141d07 a6271a69 a646852d a658c2d2 a6722bab a687828d a69c6261 a69dda06 a6ae991e a6e79f8c a6ead3e9 a6ef8cf4 a6f3b32e a73be9dc a78918d2 a7ae5d2e a7bb331b a812fa87 a815da59 a8188e10 a84f19bd a8653e61 a880942b a8e8e771 a8f2d916 a913f7ed a92e1d63 a9501a90 a96fa364 a9757c36 a985cda8 a9d1ee82 a9e5c620 a9f3cd26 a9f4c5da aa0eacf0 aa76d04e aaa52251 aaafeee4 aab7e5d0 ab06f77a ab1a4fbb ab1bacc5 abd97bec ac693ec4 ac7e989c acb5e3b9 acc0745c acc657a4 aceb34a4 ad25daf8 ad574f63 ad8f3df1 ad94ad44 adf00154 ae30aa37 ae31307b ae39ddb2 ae705b72 ae928e7c ae9ad8d7 aeacab1d aee30864 af05a9e4 af3458d7 af4e90fd af536a53 af53c40f af5cee79 af6b5874 afa0fa25 afb9be66 afd2bac0 afdc6c47 b017a4a3 b0340357 b03710b9 b044d5d5 b095d870 b09f2688 b0a2e86f b0c93eaa b10076d6 b1940d82 b19efaa1 b1a28532 b1bd8eff b1bef751 b1d2ed6f b1edd65e b2416124 b24b7ac0 b2994003 b2a78c38 b2aa8487 b2efe807 b2f5c133 b32f19d8 b33c5734 b36150e8 b3765262 b3994c72 b3a89dcf b3b5bd70 b3ca62d9 b3ce8070 b3ce9ab2 b3f05797 b4163d6a b44a2b0c b48b9af1 b48e9e88 b493341e b4d3accc b4ddfd18 b4f6835e b4fd16ba b52ab07d b52edfda b538061f b5a04eb9 b5bc80e3 b5f01759 b617666a b683e105 b68e1e31 b6ace59d b6bd57f2 b6d69aee b6f53921 b7074210 b75cc515 b79344aa b79bb807 b7a37929 b7a84b67 b7aa6b6d b7b8a15f b7d5cc6a b80af663 b83833c8 b83a5535 b84cf1f4 b8784ae1 b89d41f0 b8ee6667 b926c4a7 b94901cf b9962a27 b9a63aa7 b9bae719 b9ce4ee0 b9ddd748 ba65adb6 ba76982d ba7a7b1d ba851482 ba912b8c ba96b06d baa5f3c2 baacf377 bac04178 badd0b64 baf19015 bb2ece74 bb774cdd bbacd575 bbbae50f bc33a42f bc34a4e7 bc4b3bf6 bc70ffee bc8323e2 bca97037 bcb6b3f9 bcfae606 bd0047e9 bd02473c bd24c8c2 bd3a9c37 bd4f8cee bd70def2 bd842d26 bd87c1be bd890742 bd9a54d8 bde994ac bdec644f bdfa1792 be0d3106 be1c483f be1e32c8 be61eaab be6470cf beb5c3de bec4a258 becade48 bee6eb17 bf194a08 bf28de81 bf3d00bf bf708519 bf730c35 bf78144e bfa79799 bfe31006 c052fa19 c05611ee c07c6aeb c07f4ccb c09f6066 c0a02c38 c0d4f5e9 c0d6ee4b c114cf69 c115fcca c118b0c9 c11ba661 c12bd22d c12bfb42 c14e8f86 c17bb345 c17bf5d6 c1b019f5 c1d79cb1 c216198d c24a5024 c2a661f0 c2f743c6 c305fc6c c309c885 c31d9629 c3314d50 c33831bc c3496c95 c38c778f c3a400b9 c3b0d190 c3d7ad47 c3e93e38 c407b83a c42080b8 c4361688 c436e591 c48bb03e c4aa9e82 c4ff4d78 c556fa09 c571b304 c589fc00 c58cd4f4 c58eecde c5910617 c5b4b8e8 c5b52f50 c5d482b2 c5d59d1f c609abfc c6118985 c638fdf1 c64a40f3 c65278b3 c662c9fe c69aaaf9 c6b71211 c6b920c6 c6bde967 c6c4dcd8 c70ef75e c71855b1 c72a43cb c7333e2c c76adcb3 c788a80e c7bd071f c7c7947a c819eeee c857d3c1 c859143d c876fc12 c8789a61 c8c25166 c8ce3b62 c8e073b6 c8fb4e6b c911d357 c91fd01c c937da58 c9431389 c9a528a7 c9e86755 c9ede907 ca183165 caae4a86 cada9748 cb07d89d cb0f6255 cb1d52e6 cb2a4b53 cb455c21 cb4c8d32 cb575780 cb86f730 cb9ae3b0 cbaa00c9 cbcbb0f7 cbd8c5e3 cc04a024 cc6f99e2 cca24a2e cca31eca ccc1701f ccfb3b45 cd166eb1 cd33eda7 cd35c1e8 cd46b3c5 cd6e8568 cd70d8f0 cda9e9cf cdb7293c cdc3c516 cdf92bf9 ce49f92e ce5ee5c4 ce90f2b5 ce99071c cec6b59b cef681c7 cf1799e8 cf5abaca cf6689c0 cf70fb7a cf776323 cf809553 cf8c4ed9 cf8c9eb7 cf9e3e8d cfb4db76 cfbebca4 cfd3387b cff0c9e0 cff17bfc d02091d5 d02aca36 d034cdcf d05bdd3f d0b9f1bb d0c9a202 d0f4e260 d10959d1 d1399200 d1474d88 d14dd4cb d15de6a7 d1747069 d187545b d1ee2b55 d21107d8 d26e464b d27f6d6f d29d7465 d2a03bed d2b6173d d2c29df3 d2da854c d3259854 d32a68f0 d363d1ad d37b1e23 d3f3e023 d3f4aee2 d41e06db d4234767 d42656e4 d42f0629 d435138b d44e39a6 d46d1363 d4acf90e d4f5052c d5536d2b d5a49bfd d5d24e1f d5da42b0 d5f49c69 d62d07a6 d64ae57c d665e53f d675e784 d686f795 d6a5c87a d6affa21 d7032e16 d705da91 d70cf5e3 d7199876 d75d6358 d766cf0e d77bf532 d78c15d1 d78e0172 d796c617 d797e20e d7e320ad d81466c6 d81b030e d82fe165 d868b5ca d87f40dc d88884fb d89ae2fb d8ca4240 d902c17f d90ea1a0 d93445c4 d935f2fa d9363d91 da48eeea da8af714 daa22a27 dac5328c daee5874 db206263 db293876 db4d43a6 db55e539 db5ad353 db765eff db7f758a db92d7b7 dbee2e28 dbf56b05 dbf9aba1 dc168313 dc621e9a dc8b174b dc917ccf dca80cd8 dcb0a318 dcbfac4b dcc84733 dd072f61 dd0fcf2d dd237530 dd3d44e5 dd94d412 dde980d7 ddfaf884 de0808d7 de1a781d de2f53ea de83b86a dea0b417 debc36f1 deeb21b2 df45373b df4fd9c5 df555ed3 df5c59bd df8f1b19 df8fdb6f dfd7c795 e01cce9d e0327d69 e0398d98 e08364e7 e0a3201d e0a84f52 e0d78b03 e112996c e130d121 e13bb2ef e1425fd9 e16e09a1 e17ba75f e18a3446 e18f4162 e19b0701 e1a36445 e1bf5cdd e1f8e7d3 e21833e0 e24dbbb0 e26dc2a2 e27a16e0 e2a87fdd e30f81cd e318110f e3318a33 e3320e80 e352a47d e3631d90 e392d04d e39e532a e45dc68d e4755376 e4b1c854 e4bc6e2b e4c92555 e4d53488 e4ec56df e501067a e5378e0e e5380e1c e560d0f0 e62c12bd e63505e5 e6362d26 e67e86a5 e697475f e6a07fd2 e6c0319b e710369a e71be146 e71ff232 e75c88ff e75de351 e76aae3b e7e55be9 e85ecc57 e87633e4 e88175f9 e88dbec2 e8ad805d e8ff1d76 e909a531 e919508c e964691b e978c694 e9acf098 e9d0d089 e9f1ea8d e9fb0b66 ea22122c ea3297dc ea39a9fd ea4856c8 ea98e21e eae22f37 eaed9e0b eb169105 eb28121f eb293142 eb309a53 eb448db7 eb67b711 eb88f7e9 eb8a007d ebd5767d ebe8f263 ebf87122 ebfb0ef4 ec02ac48 ec151bf8 ec175381 ec39693a ec733c9b ec7d3f99 ec7e48ca ec937db1 ecf167e5 ecf51d1f ed519711 ed6db1d9 ed7ca3f9 ede37f1e edf1ae1d edff5ad6 ee0f7b44 ee231062 ee3d0818 ee546afb ee6a5b7e ee75407a ee7bffc7 eebc9271 eec7e536 eefb3e6f ef03f2fc ef046283 ef4e3b97 ef8cab8e efb02225 efd0de76 efd1f9df efe5e937 eff57694 f01b941e f021df47 f07039e6 f07fd681 f0ce8bf7 f11eb398 f13d9f8b f154b8b5 f15f557f f161fdab f17419e4 f198485f f1a22674 f1ba091b f232a5f8 f2339d2c f23bf5d0 f28603ff f2a19397 f2ae71e6 f2b64522 f3432bbd f35dc584 f38837d1 f39a75d3 f3c074ea f3eb0784 f3eb395d f3fbfa02 f43776cd f441efa4 f465ee6e f494c2d0 f4c7313d f4edbb49 f4f57b0c f511f868 f525565c f5291e03 f5a9995f f5c87c09 f5cc1852 f5e888e5 f6308b4c f6381509 f6555968 f6872b91 f6a38c5b f6c5b5b9 f7011147 f7236bce f73712d6 f756d03f f757b242 f76bef93 f771088c f779a3c0 f79b84e4 f7a150e8 f7d22beb f7e9d889 f83d26f9 f84c462d f85931de f886cc8e f89bc842 f8a72e19 f8e19a45 f9822da3 f9a9a571 f9af5801 f9bbb650 f9c824a8 fa06bdfc fa20a47d fa784ba7 fa78f4e4 faa97547 fac190d3 fb038d24 fb41e58e fb4b9f10 fb601e53 fb809db3 fbc2ad1f fbfbf94e fc607a5b fc6406d6 fcd0d860 fcee6e30 fd6959b8 fd74fc90 fd8544e8 fda44a17 fda4bce7 fdbe1a15 fdf6dd0b fe0b37c3 fe159a29 fe47de14 fe85eff4 fe9a9e0d fea04bcc fec34745 ff114f0d ff29e748 ff6fda26 ff862ec0 ff9ac50d ffd14b7b fff91c40".split(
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

/** A full name of the kind, whoever may have it already. */
export function drawNameOf(
  kind: FirstNameKind,
  code: CountryCode,
  rng: Rng,
): { readonly first: string; readonly last: string } {
  const name = drawName(code, new Set(), rng);
  const womans = kind === "woman" ? drawWomansName(code, name.last, new Set(), rng) : null;
  return womans === null ? name : { ...name, first: womans };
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
