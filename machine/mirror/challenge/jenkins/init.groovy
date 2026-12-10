import hudson.security.FullControlOnceLoggedInAuthorizationStrategy
import hudson.security.HudsonPrivateSecurityRealm
import jenkins.model.Jenkins


def instance = Jenkins.get()
def marker = new File(instance.rootDir, ".alpha-bootstrap-complete")

if (!marker.exists()) {
    def settings = new File("/etc/jenkins/bootstrap.env")
        .readLines()
        .findAll { it.contains("=") }
        .collectEntries { line -> line.split("=", 2) as List }

    def realm = new HudsonPrivateSecurityRealm(false)
    realm.createAccount(settings["JENKINS_USER"], settings["JENKINS_PASS"])
    instance.setSecurityRealm(realm)

    def authorization = new FullControlOnceLoggedInAuthorizationStrategy()
    authorization.setAllowAnonymousRead(false)
    instance.setAuthorizationStrategy(authorization)
    instance.setNumExecutors(0)
    instance.save()

    marker.text = "Jenkins administrator initialized\n"
}
