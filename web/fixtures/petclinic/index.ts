import type { Dependency, Endpoint, Repo, TreeNode } from "@/lib/api/contract";

const java = "src/main/java/org/springframework/samples/petclinic/";
const resources = "src/main/resources/";
const tests = "src/test/java/org/springframework/samples/petclinic/";

export const paths = {
  owner: `${java}owner/Owner.java`,
  ownerController: `${java}owner/OwnerController.java`,
  ownerRepository: `${java}owner/OwnerRepository.java`,
  petController: `${java}owner/PetController.java`,
  petValidator: `${java}owner/PetValidator.java`,
  visitController: `${java}owner/VisitController.java`,
  vetController: `${java}vet/VetController.java`,
  welcomeController: `${java}system/WelcomeController.java`,
  crashController: `${java}system/CrashController.java`,
  pom: "pom.xml",
  properties: `${resources}application.properties`,
};

export const files: Record<string, string> = {
  [paths.owner]: `package org.springframework.samples.petclinic.owner;

import java.util.ArrayList;
import java.util.List;

import org.springframework.samples.petclinic.model.Person;
import org.springframework.util.Assert;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

@Entity
@Table(name = "owners")
public class Owner extends Person {

	@Column(name = "address")
	@NotBlank
	private String address;

	@Column(name = "city")
	@NotBlank
	private String city;

	@Column(name = "telephone")
	@NotBlank
	@Pattern(regexp = "\\\\d{10}", message = "Telephone must be a 10-digit number")
	private String telephone;

	@OneToMany(cascade = CascadeType.ALL, fetch = FetchType.EAGER)
	@JoinColumn(name = "owner_id")
	@OrderBy("name")
	private final List<Pet> pets = new ArrayList<>();

	public String getAddress() {
		return this.address;
	}

	public void setAddress(String address) {
		this.address = address;
	}

	public String getCity() {
		return this.city;
	}

	public void setCity(String city) {
		this.city = city;
	}

	public String getTelephone() {
		return this.telephone;
	}

	public void setTelephone(String telephone) {
		this.telephone = telephone;
	}

	public List<Pet> getPets() {
		return this.pets;
	}

	public void addPet(Pet pet) {
		if (pet.isNew()) {
			getPets().add(pet);
		}
	}

	public Pet getPet(Integer id) {
		for (Pet pet : getPets()) {
			if (!pet.isNew() && pet.getId().equals(id)) {
				return pet;
			}
		}
		return null;
	}

	public void addVisit(Integer petId, Visit visit) {
		Assert.notNull(petId, "Pet identifier must not be null!");
		Assert.notNull(visit, "Visit must not be null!");

		Pet pet = getPet(petId);

		Assert.notNull(pet, "Invalid Pet identifier!");

		pet.addVisit(visit);
	}

}
`,
  [paths.ownerController]: `package org.springframework.samples.petclinic.owner;

import java.util.List;
import java.util.Objects;
import java.util.Optional;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.validation.BindingResult;
import org.springframework.web.bind.WebDataBinder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.InitBinder;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.servlet.ModelAndView;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import jakarta.validation.Valid;

@Controller
class OwnerController {

	private static final String VIEWS_OWNER_CREATE_OR_UPDATE_FORM = "owners/createOrUpdateOwnerForm";

	private final OwnerRepository owners;

	public OwnerController(OwnerRepository owners) {
		this.owners = owners;
	}

	@InitBinder
	public void setAllowedFields(WebDataBinder dataBinder) {
		dataBinder.setDisallowedFields("id");
	}

	@ModelAttribute("owner")
	public Owner findOwner(@PathVariable(name = "ownerId", required = false) Integer ownerId) {
		return ownerId == null ? new Owner()
				: this.owners.findById(ownerId)
					.orElseThrow(() -> new IllegalArgumentException("Owner not found with id: " + ownerId));
	}

	@GetMapping("/owners/new")
	public String initCreationForm() {
		return VIEWS_OWNER_CREATE_OR_UPDATE_FORM;
	}

	@PostMapping("/owners/new")
	public String processCreationForm(@Valid Owner owner, BindingResult result, RedirectAttributes redirectAttributes) {
		if (result.hasErrors()) {
			redirectAttributes.addFlashAttribute("error", "There was an error in creating the owner.");
			return VIEWS_OWNER_CREATE_OR_UPDATE_FORM;
		}

		this.owners.save(owner);
		redirectAttributes.addFlashAttribute("message", "New Owner Created");
		return "redirect:/owners/" + owner.getId();
	}

	@GetMapping("/owners/find")
	public String initFindForm() {
		return "owners/findOwners";
	}

	@GetMapping("/owners")
	public String processFindForm(@RequestParam(defaultValue = "1") int page, Owner owner, BindingResult result,
			Model model) {
		String lastName = owner.getLastName();
		if (lastName == null) {
			lastName = "";
		}

		Page<Owner> ownersResults = findPaginatedForOwnersLastName(page, lastName);
		if (ownersResults.isEmpty()) {
			result.rejectValue("lastName", "notFound", "not found");
			return "owners/findOwners";
		}

		if (ownersResults.getTotalElements() == 1) {
			owner = ownersResults.iterator().next();
			return "redirect:/owners/" + owner.getId();
		}

		return addPaginationModel(page, model, ownersResults);
	}

	private String addPaginationModel(int page, Model model, Page<Owner> paginated) {
		List<Owner> listOwners = paginated.getContent();
		model.addAttribute("currentPage", page);
		model.addAttribute("totalPages", paginated.getTotalPages());
		model.addAttribute("totalItems", paginated.getTotalElements());
		model.addAttribute("listOwners", listOwners);
		return "owners/ownersList";
	}

	private Page<Owner> findPaginatedForOwnersLastName(int page, String lastname) {
		int pageSize = 5;
		Pageable pageable = PageRequest.of(page - 1, pageSize);
		return owners.findByLastNameStartingWith(lastname, pageable);
	}

	@GetMapping("/owners/{ownerId}/edit")
	public String initUpdateOwnerForm() {
		return VIEWS_OWNER_CREATE_OR_UPDATE_FORM;
	}

	@PostMapping("/owners/{ownerId}/edit")
	public String processUpdateOwnerForm(@Valid Owner owner, BindingResult result, @PathVariable("ownerId") int ownerId,
			RedirectAttributes redirectAttributes) {
		if (result.hasErrors()) {
			redirectAttributes.addFlashAttribute("error", "There was an error in updating the owner.");
			return VIEWS_OWNER_CREATE_OR_UPDATE_FORM;
		}

		if (!Objects.equals(owner.getId(), ownerId)) {
			result.rejectValue("id", "mismatch", "The owner ID in the form does not match the URL.");
			redirectAttributes.addFlashAttribute("error", "Owner ID mismatch. Please try again.");
			return "redirect:/owners/{ownerId}/edit";
		}

		owner.setId(ownerId);
		this.owners.save(owner);
		redirectAttributes.addFlashAttribute("message", "Owner Values Updated");
		return "redirect:/owners/{ownerId}";
	}

	@GetMapping("/owners/{ownerId}")
	public ModelAndView showOwner(@PathVariable("ownerId") int ownerId) {
		ModelAndView mav = new ModelAndView("owners/ownerDetails");
		Optional<Owner> optionalOwner = this.owners.findById(ownerId);
		Owner owner = optionalOwner.orElseThrow(() -> new IllegalArgumentException("Owner not found with id: " + ownerId));
		mav.addObject(owner);
		return mav;
	}

}
`,
  [paths.ownerRepository]: `package org.springframework.samples.petclinic.owner;

import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface OwnerRepository extends JpaRepository<Owner, Integer> {

	@Query("SELECT ptype FROM PetType ptype ORDER BY ptype.name")
	List<PetType> findPetTypes();

	Page<Owner> findByLastNameStartingWith(String lastName, Pageable pageable);

	Optional<Owner> findById(Integer id);

}
`,
  [paths.petController]: `package org.springframework.samples.petclinic.owner;

import java.time.LocalDate;
import java.util.Collection;
import java.util.Optional;

import org.springframework.stereotype.Controller;
import org.springframework.ui.ModelMap;
import org.springframework.util.StringUtils;
import org.springframework.validation.BindingResult;
import org.springframework.web.bind.WebDataBinder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.InitBinder;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import jakarta.validation.Valid;

@Controller
@RequestMapping("/owners/{ownerId}")
class PetController {

	private static final String VIEWS_PETS_CREATE_OR_UPDATE_FORM = "pets/createOrUpdatePetForm";

	private final OwnerRepository owners;

	public PetController(OwnerRepository owners) {
		this.owners = owners;
	}

	@ModelAttribute("types")
	public Collection<PetType> populatePetTypes() {
		return this.owners.findPetTypes();
	}

	@ModelAttribute("owner")
	public Owner findOwner(@PathVariable("ownerId") int ownerId) {
		Optional<Owner> optionalOwner = this.owners.findById(ownerId);
		return optionalOwner.orElseThrow(() -> new IllegalArgumentException("Owner not found with id: " + ownerId));
	}

	@InitBinder("owner")
	public void initOwnerBinder(WebDataBinder dataBinder) {
		dataBinder.setDisallowedFields("id");
	}

	@InitBinder("pet")
	public void initPetBinder(WebDataBinder dataBinder) {
		dataBinder.setValidator(new PetValidator());
	}

	@GetMapping("/pets/new")
	public String initCreationForm(Owner owner, ModelMap model) {
		Pet pet = new Pet();
		owner.addPet(pet);
		return VIEWS_PETS_CREATE_OR_UPDATE_FORM;
	}

	@PostMapping("/pets/new")
	public String processCreationForm(Owner owner, @Valid Pet pet, BindingResult result,
			RedirectAttributes redirectAttributes) {
		if (StringUtils.hasText(pet.getName()) && pet.isNew() && owner.getPet(pet.getName(), true) != null) {
			result.rejectValue("name", "duplicate", "already exists");
		}

		LocalDate currentDate = LocalDate.now();
		if (pet.getBirthDate() != null && pet.getBirthDate().isAfter(currentDate)) {
			result.rejectValue("birthDate", "typeMismatch.birthDate");
		}

		if (result.hasErrors()) {
			return VIEWS_PETS_CREATE_OR_UPDATE_FORM;
		}

		owner.addPet(pet);
		this.owners.save(owner);
		redirectAttributes.addFlashAttribute("message", "New Pet has been Added");
		return "redirect:/owners/{ownerId}";
	}

	@GetMapping("/pets/{petId}/edit")
	public String initUpdateForm() {
		return VIEWS_PETS_CREATE_OR_UPDATE_FORM;
	}

	@PostMapping("/pets/{petId}/edit")
	public String processUpdateForm(Owner owner, @Valid Pet pet, BindingResult result,
			RedirectAttributes redirectAttributes) {
		if (result.hasErrors()) {
			return VIEWS_PETS_CREATE_OR_UPDATE_FORM;
		}

		owner.addPet(pet);
		this.owners.save(owner);
		redirectAttributes.addFlashAttribute("message", "Pet details has been edited");
		return "redirect:/owners/{ownerId}";
	}

}
`,
  [paths.petValidator]: `package org.springframework.samples.petclinic.owner;

import org.springframework.util.StringUtils;
import org.springframework.validation.Errors;
import org.springframework.validation.Validator;

public class PetValidator implements Validator {

	private static final String REQUIRED = "required";

	@Override
	public void validate(Object obj, Errors errors) {
		Pet pet = (Pet) obj;
		String name = pet.getName();
		// name validation
		if (!StringUtils.hasText(name)) {
			errors.rejectValue("name", REQUIRED, REQUIRED);
		}

		// type validation
		if (pet.isNew() && pet.getType() == null) {
			errors.rejectValue("type", REQUIRED, REQUIRED);
		}

		// birth date validation
		if (pet.getBirthDate() == null) {
			errors.rejectValue("birthDate", REQUIRED, REQUIRED);
		}
	}

	@Override
	public boolean supports(Class<?> clazz) {
		return Pet.class.isAssignableFrom(clazz);
	}

}
`,
  [paths.visitController]: `package org.springframework.samples.petclinic.owner;

import java.util.Map;
import java.util.Optional;

import org.springframework.stereotype.Controller;
import org.springframework.validation.BindingResult;
import org.springframework.web.bind.WebDataBinder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.InitBinder;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import jakarta.validation.Valid;

@Controller
class VisitController {

	private final OwnerRepository owners;

	public VisitController(OwnerRepository owners) {
		this.owners = owners;
	}

	@InitBinder
	public void setAllowedFields(WebDataBinder dataBinder) {
		dataBinder.setDisallowedFields("id");
	}

	@ModelAttribute("visit")
	public Visit loadPetWithVisit(@PathVariable("ownerId") int ownerId, @PathVariable("petId") int petId,
			Map<String, Object> model) {
		Optional<Owner> optionalOwner = owners.findById(ownerId);
		Owner owner = optionalOwner.orElseThrow(() -> new IllegalArgumentException("Owner not found with id: " + ownerId));

		Pet pet = owner.getPet(petId);
		model.put("pet", pet);
		model.put("owner", owner);

		Visit visit = new Visit();
		pet.addVisit(visit);
		return visit;
	}

	@GetMapping("/owners/{ownerId}/pets/{petId}/visits/new")
	public String initNewVisitForm() {
		return "pets/createOrUpdateVisitForm";
	}

	@PostMapping("/owners/{ownerId}/pets/{petId}/visits/new")
	public String processNewVisitForm(@ModelAttribute Owner owner, @PathVariable int petId, @Valid Visit visit,
			BindingResult result, RedirectAttributes redirectAttributes) {
		if (result.hasErrors()) {
			return "pets/createOrUpdateVisitForm";
		}

		owner.addVisit(petId, visit);
		this.owners.save(owner);
		redirectAttributes.addFlashAttribute("message", "Your visit has been booked");
		return "redirect:/owners/{ownerId}";
	}

}
`,
  [paths.vetController]: `package org.springframework.samples.petclinic.vet;

import java.util.List;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;

@Controller
class VetController {

	private final VetRepository vetRepository;

	public VetController(VetRepository vetRepository) {
		this.vetRepository = vetRepository;
	}

	@GetMapping("/vets.html")
	public String showVetList(@RequestParam(defaultValue = "1") int page, Model model) {
		Vets vets = new Vets();
		Page<Vet> paginated = findPaginated(page);
		vets.getVetList().addAll(paginated.toList());
		return addPaginationModel(page, paginated, model);
	}

	private String addPaginationModel(int page, Page<Vet> paginated, Model model) {
		List<Vet> listVets = paginated.getContent();
		model.addAttribute("currentPage", page);
		model.addAttribute("totalPages", paginated.getTotalPages());
		model.addAttribute("totalItems", paginated.getTotalElements());
		model.addAttribute("listVets", listVets);
		return "vets/vetList";
	}

	private Page<Vet> findPaginated(int page) {
		int pageSize = 5;
		Pageable pageable = PageRequest.of(page - 1, pageSize);
		return vetRepository.findAll(pageable);
	}

	@GetMapping({ "/vets" })
	public @ResponseBody Vets showResourcesVetList() {
		Vets vets = new Vets();
		vets.getVetList().addAll(this.vetRepository.findAll());
		return vets;
	}

}
`,
  [paths.welcomeController]: `package org.springframework.samples.petclinic.system;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
class WelcomeController {

	@GetMapping("/")
	public String welcome() {
		return "welcome";
	}

}
`,
  [paths.crashController]: `package org.springframework.samples.petclinic.system;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
class CrashController {

	@GetMapping("/oups")
	public String triggerException() {
		throw new RuntimeException(
				"Expected: controller used to showcase what happens when an exception is thrown");
	}

}
`,
  [paths.pom]: `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>

  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.4.2</version>
    <relativePath></relativePath>
  </parent>

  <groupId>org.springframework.samples</groupId>
  <artifactId>spring-petclinic</artifactId>
  <version>3.4.0-SNAPSHOT</version>

  <name>petclinic</name>

  <properties>
    <java.version>17</java.version>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>

  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-actuator</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-cache</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-data-jpa</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-validation</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-thymeleaf</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-test</artifactId>
      <scope>test</scope>
    </dependency>

    <dependency>
      <groupId>com.h2database</groupId>
      <artifactId>h2</artifactId>
      <scope>runtime</scope>
    </dependency>
    <dependency>
      <groupId>com.mysql</groupId>
      <artifactId>mysql-connector-j</artifactId>
      <scope>runtime</scope>
    </dependency>
    <dependency>
      <groupId>org.postgresql</groupId>
      <artifactId>postgresql</artifactId>
      <scope>runtime</scope>
    </dependency>

    <dependency>
      <groupId>javax.cache</groupId>
      <artifactId>cache-api</artifactId>
    </dependency>
    <dependency>
      <groupId>com.github.ben-manes.caffeine</groupId>
      <artifactId>caffeine</artifactId>
    </dependency>
    <dependency>
      <groupId>org.webjars.npm</groupId>
      <artifactId>bootstrap</artifactId>
      <version>5.3.3</version>
    </dependency>
    <dependency>
      <groupId>org.webjars.npm</groupId>
      <artifactId>font-awesome</artifactId>
      <version>4.7.0</version>
    </dependency>
  </dependencies>

</project>
`,
  [paths.properties]: `# database init, supports mysql too
database=h2
spring.sql.init.schema-locations=classpath*:db/\${database}/schema.sql
spring.sql.init.data-locations=classpath*:db/\${database}/data.sql

# Web
spring.thymeleaf.mode=HTML

# JPA
spring.jpa.hibernate.ddl-auto=none
spring.jpa.open-in-view=false

# Internationalization
spring.messages.basename=messages/messages

# Actuator
management.endpoints.web.exposure.include=*

# Logging
logging.level.org.springframework=INFO

# Maximum time static resources should be cached
spring.web.resources.cache.cachecontrol.max-age=12h
`,
};

const otherFiles = [
  ".github/workflows/maven-build.yml",
  "README.md",
  "build.gradle",
  "docker-compose.yml",
  `${java}PetClinicApplication.java`,
  `${java}PetClinicRuntimeHints.java`,
  `${java}model/BaseEntity.java`,
  `${java}model/NamedEntity.java`,
  `${java}model/Person.java`,
  `${java}owner/Pet.java`,
  `${java}owner/PetType.java`,
  `${java}owner/PetTypeFormatter.java`,
  `${java}owner/Visit.java`,
  `${java}system/CacheConfiguration.java`,
  `${java}system/WebConfiguration.java`,
  `${java}vet/Specialty.java`,
  `${java}vet/Vet.java`,
  `${java}vet/VetRepository.java`,
  `${java}vet/Vets.java`,
  `${resources}application-mysql.properties`,
  `${resources}application-postgres.properties`,
  `${resources}db/h2/data.sql`,
  `${resources}db/h2/schema.sql`,
  `${resources}templates/error.html`,
  `${resources}templates/fragments/layout.html`,
  `${resources}templates/owners/createOrUpdateOwnerForm.html`,
  `${resources}templates/owners/findOwners.html`,
  `${resources}templates/owners/ownerDetails.html`,
  `${resources}templates/owners/ownersList.html`,
  `${resources}templates/pets/createOrUpdatePetForm.html`,
  `${resources}templates/pets/createOrUpdateVisitForm.html`,
  `${resources}templates/vets/vetList.html`,
  `${resources}templates/welcome.html`,
  `${tests}PetClinicIntegrationTests.java`,
  `${tests}owner/OwnerControllerTests.java`,
  `${tests}owner/PetControllerTests.java`,
  `${tests}owner/PetValidatorTests.java`,
  `${tests}owner/VisitControllerTests.java`,
];

const allPaths = [...Object.keys(files), ...otherFiles];

function buildTree(list: string[]): TreeNode {
  const root: TreeNode = { path: "", name: "", kind: "dir", children: [] };
  for (const path of list) {
    let node = root;
    const parts = path.split("/");
    parts.forEach((part, index) => {
      const childPath = parts.slice(0, index + 1).join("/");
      const kind = index === parts.length - 1 ? "file" : "dir";
      let child = node.children?.find((item) => item.path === childPath);
      if (!child) {
        child = {
          path: childPath,
          name: part,
          kind,
          ...(kind === "dir" ? { children: [] } : {}),
        };
        node.children?.push(child);
      }
      node = child;
    });
  }
  const sort = (node: TreeNode) => {
    node.children?.sort((a, b) =>
      a.kind === b.kind
        ? a.name.localeCompare(b.name)
        : a.kind === "dir"
          ? -1
          : 1,
    );
    node.children?.forEach(sort);
  };
  sort(root);
  return root;
}

export const tree = buildTree(allPaths);

export const repo: Repo = {
  id: "spring-petclinic",
  url: "https://github.com/spring-projects/spring-petclinic",
  fullName: "spring-projects/spring-petclinic",
  commitSha: "main",
  status: "indexed",
  fileCount: allPaths.length,
};

export function lineOf(path: string, needle: string, from = 1): number {
  const lines = files[path].split("\n");
  const index = lines.findIndex(
    (line, i) => i + 1 >= from && line.includes(needle),
  );
  if (index === -1) throw new Error(`Fixture ${path} has no "${needle}"`);
  return index + 1;
}

export function rangeOf(path: string, start: string, end: string) {
  const startLine = lineOf(path, start);
  return { path, startLine, endLine: lineOf(path, end, startLine) };
}

const route = (
  method: string,
  path: string,
  handler: string,
  file: string,
): Endpoint => ({
  method,
  path,
  handler,
  file,
  line: lineOf(file, ` ${handler.split(".").pop()}(`),
});

export const endpoints: Endpoint[] = [
  route("GET", "/", "WelcomeController.welcome", paths.welcomeController),
  route(
    "GET",
    "/oups",
    "CrashController.triggerException",
    paths.crashController,
  ),
  route(
    "GET",
    "/owners/new",
    "OwnerController.initCreationForm",
    paths.ownerController,
  ),
  route(
    "POST",
    "/owners/new",
    "OwnerController.processCreationForm",
    paths.ownerController,
  ),
  route(
    "GET",
    "/owners/find",
    "OwnerController.initFindForm",
    paths.ownerController,
  ),
  route(
    "GET",
    "/owners",
    "OwnerController.processFindForm",
    paths.ownerController,
  ),
  route(
    "GET",
    "/owners/{ownerId}/edit",
    "OwnerController.initUpdateOwnerForm",
    paths.ownerController,
  ),
  route(
    "POST",
    "/owners/{ownerId}/edit",
    "OwnerController.processUpdateOwnerForm",
    paths.ownerController,
  ),
  route(
    "GET",
    "/owners/{ownerId}",
    "OwnerController.showOwner",
    paths.ownerController,
  ),
  route(
    "GET",
    "/owners/{ownerId}/pets/new",
    "PetController.initCreationForm",
    paths.petController,
  ),
  route(
    "POST",
    "/owners/{ownerId}/pets/new",
    "PetController.processCreationForm",
    paths.petController,
  ),
  route(
    "GET",
    "/owners/{ownerId}/pets/{petId}/edit",
    "PetController.initUpdateForm",
    paths.petController,
  ),
  route(
    "POST",
    "/owners/{ownerId}/pets/{petId}/edit",
    "PetController.processUpdateForm",
    paths.petController,
  ),
  route(
    "GET",
    "/owners/{ownerId}/pets/{petId}/visits/new",
    "VisitController.initNewVisitForm",
    paths.visitController,
  ),
  route(
    "POST",
    "/owners/{ownerId}/pets/{petId}/visits/new",
    "VisitController.processNewVisitForm",
    paths.visitController,
  ),
  route("GET", "/vets.html", "VetController.showVetList", paths.vetController),
  route(
    "GET",
    "/vets",
    "VetController.showResourcesVetList",
    paths.vetController,
  ),
];

const starter = (name: string, ecosystem = "maven"): Dependency => ({
  ecosystem,
  name,
  file: paths.pom,
});

export const dependencies: Dependency[] = [
  {
    ...starter("org.springframework.boot:spring-boot-starter-parent"),
    version: "3.4.2",
  },
  starter("org.springframework.boot:spring-boot-starter-actuator"),
  starter("org.springframework.boot:spring-boot-starter-cache"),
  starter("org.springframework.boot:spring-boot-starter-data-jpa"),
  starter("org.springframework.boot:spring-boot-starter-web"),
  starter("org.springframework.boot:spring-boot-starter-validation"),
  starter("org.springframework.boot:spring-boot-starter-thymeleaf"),
  starter("org.springframework.boot:spring-boot-starter-test"),
  starter("com.h2database:h2"),
  starter("com.mysql:mysql-connector-j"),
  starter("org.postgresql:postgresql"),
  starter("javax.cache:cache-api"),
  starter("com.github.ben-manes.caffeine:caffeine"),
  { ...starter("org.webjars.npm:bootstrap"), version: "5.3.3" },
  { ...starter("org.webjars.npm:font-awesome"), version: "4.7.0" },
];
